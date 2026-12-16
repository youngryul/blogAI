-- =============================================================================
-- 크레딧: 요금제 계정 + 원장(ledger)
-- =============================================================================
-- - 잔액은 credit_ledger.delta 의 합계다. 잔액 컬럼을 따로 두지 않아 이력과 잔액이 어긋나지 않는다.
-- - 사용자는 조회만 할 수 있다. 지급·차감은 security definer 함수로만, 환불은 service_role 로만 한다.
-- - 매월(한국 시간 기준) 첫 사용 시 요금제 크레딧만큼 "부족분을 채워" 지급한다 (무료분은 이월되지 않음).
-- 여러 번 실행해도 안전합니다.

create table if not exists public.credit_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'starter', 'pro', 'business')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists credit_accounts_set_updated_at on public.credit_accounts;
create trigger credit_accounts_set_updated_at
  before update on public.credit_accounts
  for each row execute function public.set_updated_at();

create table if not exists public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- 지급(+) / 차감(-). 월 지급 표시는 부족분이 없을 때 0 으로 남긴다.
  delta integer not null check (delta <> 0 or reason = 'monthly_grant'),
  -- monthly_grant | content | section_regenerate | image_regenerate | review | reel_script | refund | purchase | adjust
  reason text not null,
  -- 중복 차감 방지 키. content:<id>, grant:YYYY-MM, refund:<원래 키> 등
  ref_key text,
  content_id uuid references public.contents (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, ref_key)
);

create index if not exists credit_ledger_user_id_idx on public.credit_ledger (user_id, created_at desc);

grant select on public.credit_accounts, public.credit_ledger to authenticated;

alter table public.credit_accounts enable row level security;
alter table public.credit_ledger enable row level security;

drop policy if exists "credit_accounts_select_own" on public.credit_accounts;
create policy "credit_accounts_select_own" on public.credit_accounts
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "credit_ledger_select_own" on public.credit_ledger;
create policy "credit_ledger_select_own" on public.credit_ledger
  for select to authenticated using (user_id = auth.uid());

-- -----------------------------------------------------------------------------
-- 요금제별 월 지급 크레딧
-- -----------------------------------------------------------------------------
create or replace function public.plan_monthly_credits(p_plan text)
returns integer
language sql
immutable
as $$
  select case p_plan
    when 'starter' then 150
    when 'pro' then 400
    when 'business' then 1000
    else 30
  end
$$;

-- -----------------------------------------------------------------------------
-- 내부용: 사용자 잠금 → 계정 생성 → 이번 달 지급 → 잔액 반환
-- -----------------------------------------------------------------------------
create or replace function public.credit_prepare(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan text;
  v_balance integer;
  v_month_key text := 'grant:' || to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');
begin
  -- 같은 사용자의 동시 요청이 잔액을 동시에 읽고 둘 다 차감하는 것을 막는다 (트랜잭션 종료 시 해제)
  perform pg_advisory_xact_lock(hashtext('credit:' || p_user_id::text));

  insert into credit_accounts (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select plan into v_plan from credit_accounts where user_id = p_user_id;
  select coalesce(sum(delta), 0)::integer into v_balance from credit_ledger where user_id = p_user_id;

  if not exists (select 1 from credit_ledger where user_id = p_user_id and ref_key = v_month_key) then
    insert into credit_ledger (user_id, delta, reason, ref_key)
    values (p_user_id, greatest(0, plan_monthly_credits(v_plan) - v_balance), 'monthly_grant', v_month_key);
    v_balance := greatest(v_balance, plan_monthly_credits(v_plan));
  end if;

  return v_balance;
end;
$$;

revoke execute on function public.credit_prepare(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 잔액 조회 (로그인 사용자 본인)
-- -----------------------------------------------------------------------------
create or replace function public.get_credit_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_balance integer;
  v_plan text;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;
  v_balance := credit_prepare(v_user_id);
  select plan into v_plan from credit_accounts where user_id = v_user_id;
  return jsonb_build_object(
    'plan', v_plan,
    'balance', v_balance,
    'monthly', plan_monthly_credits(v_plan)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 차감 (로그인 사용자 본인). 같은 ref_key 로는 한 번만 차감된다.
-- 반환: { charged, insufficient, balance }
-- -----------------------------------------------------------------------------
create or replace function public.consume_credits(
  p_amount integer,
  p_reason text,
  p_ref_key text,
  p_content_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_balance integer;
  v_content_id uuid;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount';
  end if;
  if p_ref_key is null or p_ref_key like 'grant:%' or p_ref_key like 'refund:%' then
    raise exception 'invalid_ref_key';
  end if;

  v_balance := credit_prepare(v_user_id);

  -- 이미 차감된 키 (예: 같은 콘텐츠의 파이프라인 단계 재실행)는 무료
  if exists (select 1 from credit_ledger where user_id = v_user_id and ref_key = p_ref_key) then
    return jsonb_build_object('charged', false, 'insufficient', false, 'balance', v_balance);
  end if;

  if v_balance < p_amount then
    return jsonb_build_object('charged', false, 'insufficient', true, 'balance', v_balance);
  end if;

  -- 본인 콘텐츠일 때만 연결
  select id into v_content_id from contents where id = p_content_id and user_id = v_user_id;

  insert into credit_ledger (user_id, delta, reason, ref_key, content_id)
  values (v_user_id, -p_amount, p_reason, p_ref_key, v_content_id);

  return jsonb_build_object('charged', true, 'insufficient', false, 'balance', v_balance - p_amount);
end;
$$;

revoke execute on function public.consume_credits(integer, text, text, uuid) from public, anon;
grant execute on function public.consume_credits(integer, text, text, uuid) to authenticated;
revoke execute on function public.get_credit_summary() from public, anon;
grant execute on function public.get_credit_summary() to authenticated;

-- -----------------------------------------------------------------------------
-- 환불 (서버 전용: service_role). 실패한 AI 작업의 차감을 되돌린다. 한 번만 환불된다.
-- -----------------------------------------------------------------------------
create or replace function public.refund_credits(p_user_id uuid, p_ref_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry credit_ledger%rowtype;
  v_inserted integer;
begin
  select * into v_entry from credit_ledger where user_id = p_user_id and ref_key = p_ref_key;
  if not found or v_entry.delta >= 0 then
    return false;
  end if;

  insert into credit_ledger (user_id, delta, reason, ref_key, content_id)
  values (p_user_id, -v_entry.delta, 'refund', 'refund:' || p_ref_key, v_entry.content_id)
  on conflict (user_id, ref_key) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted > 0;
end;
$$;

revoke execute on function public.refund_credits(uuid, text) from public, anon, authenticated;
grant execute on function public.refund_credits(uuid, text) to service_role;

notify pgrst, 'reload schema';
