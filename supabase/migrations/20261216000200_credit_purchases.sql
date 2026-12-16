-- =============================================================================
-- 무통장 입금(계좌이체) 구매 신청
-- =============================================================================
-- 흐름: 사용자가 상품 선택 + 입금자명 입력 → 신청(pending) → 관리자가 입금 확인 후 완료(지급) 또는 반려
-- - 금액·지급량은 사용자가 보내지 않는다. 상품 키로 DB 의 credit_product 에서 정한다.
-- - 요금제 구매는 1개월 이용권이다. 같은 요금제를 다시 사면 만료일이 연장된다.
-- - 유료 크레딧(요금제·충전)은 "더하기"로 지급되어 이월된다. 무료 요금제만 매달 30 까지 "채우기".
-- 여러 번 실행해도 안전합니다.

alter table public.credit_accounts add column if not exists plan_expires_at timestamptz;

-- -----------------------------------------------------------------------------
-- 판매 상품 (TS 의 lib/credits/plans.ts PRODUCTS 와 맞춰야 한다)
-- -----------------------------------------------------------------------------
create or replace function public.credit_product(p_key text)
returns table (product_type text, plan text, credits integer, amount_krw integer, label text)
language sql
immutable
as $$
  select * from (values
    ('plan',    'starter',  150,  14900, '스타터 1개월'),
    ('plan',    'pro',      400,  29900, '프로 1개월'),
    ('plan',    'business', 1000, 69900, '비즈니스 1개월'),
    ('credits', null,       50,   5000,  '크레딧 50'),
    ('credits', null,       120,  11000, '크레딧 120'),
    ('credits', null,       300,  25000, '크레딧 300')
  ) as p(product_type, plan, credits, amount_krw, label)
  where case p.product_type
    when 'plan' then 'plan_' || p.plan
    else 'credits_' || p.credits
  end = p_key
$$;

create table if not exists public.credit_purchase_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  product_key text not null,
  product_label text not null,
  product_type text not null check (product_type in ('plan', 'credits')),
  plan text,
  credits integer not null check (credits > 0),
  amount_krw integer not null check (amount_krw > 0),
  depositor_name text not null check (char_length(depositor_name) between 1 and 30),
  status text not null default 'pending' check (status in ('pending', 'completed', 'rejected', 'canceled')),
  admin_note text,
  processed_by uuid references auth.users (id) on delete set null,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists credit_purchase_requests_user_idx on public.credit_purchase_requests (user_id, created_at desc);
create index if not exists credit_purchase_requests_status_idx on public.credit_purchase_requests (status, created_at desc);

drop trigger if exists credit_purchase_requests_set_updated_at on public.credit_purchase_requests;
create trigger credit_purchase_requests_set_updated_at
  before update on public.credit_purchase_requests
  for each row execute function public.set_updated_at();

grant select on public.credit_purchase_requests to authenticated;
alter table public.credit_purchase_requests enable row level security;

drop policy if exists "credit_purchase_requests_select_own" on public.credit_purchase_requests;
create policy "credit_purchase_requests_select_own" on public.credit_purchase_requests
  for select to authenticated using (user_id = auth.uid());

-- -----------------------------------------------------------------------------
-- 계정 준비 (재정의): 유료 요금제 만료 처리 + 무료 요금제만 매달 채우기
-- -----------------------------------------------------------------------------
create or replace function public.credit_prepare(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan text;
  v_expires timestamptz;
  v_balance integer;
  v_month_key text := 'grant:' || to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');
begin
  perform pg_advisory_xact_lock(hashtext('credit:' || p_user_id::text));

  insert into credit_accounts (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select plan, plan_expires_at into v_plan, v_expires from credit_accounts where user_id = p_user_id;

  -- 유료 이용 기간이 끝나면 무료로 되돌린다 (남은 유료 크레딧은 그대로)
  if v_plan <> 'free' and v_expires is not null and v_expires < now() then
    update credit_accounts set plan = 'free', plan_expires_at = null where user_id = p_user_id;
    v_plan := 'free';
  end if;

  select coalesce(sum(delta), 0)::integer into v_balance from credit_ledger where user_id = p_user_id;

  if v_plan = 'free'
    and not exists (select 1 from credit_ledger where user_id = p_user_id and ref_key = v_month_key) then
    insert into credit_ledger (user_id, delta, reason, ref_key)
    values (p_user_id, greatest(0, plan_monthly_credits('free') - v_balance), 'monthly_grant', v_month_key);
    v_balance := greatest(v_balance, plan_monthly_credits('free'));
  end if;

  return v_balance;
end;
$$;

revoke execute on function public.credit_prepare(uuid) from public, anon, authenticated;

-- 잔액 조회 (재정의): 만료일 포함
create or replace function public.get_credit_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_balance integer;
  v_account credit_accounts%rowtype;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;
  v_balance := credit_prepare(v_user_id);
  select * into v_account from credit_accounts where user_id = v_user_id;
  return jsonb_build_object(
    'plan', v_account.plan,
    'balance', v_balance,
    'monthly', plan_monthly_credits(v_account.plan),
    'planExpiresAt', v_account.plan_expires_at
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 사용자: 구매 신청 / 취소
-- -----------------------------------------------------------------------------
create or replace function public.create_purchase_request(p_product_key text, p_depositor_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_product record;
  v_name text := trim(coalesce(p_depositor_name, ''));
  v_id uuid;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;
  if v_name = '' or char_length(v_name) > 30 then
    raise exception 'invalid_depositor_name';
  end if;

  select * into v_product from credit_product(p_product_key);
  if not found then
    raise exception 'invalid_product';
  end if;

  if (select count(*) from credit_purchase_requests where user_id = v_user_id and status = 'pending') >= 3 then
    raise exception 'too_many_pending';
  end if;

  insert into credit_purchase_requests (
    user_id, product_key, product_label, product_type, plan, credits, amount_krw, depositor_name
  ) values (
    v_user_id, p_product_key, v_product.label, v_product.product_type, v_product.plan,
    v_product.credits, v_product.amount_krw, v_name
  )
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.cancel_purchase_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update credit_purchase_requests
  set status = 'canceled'
  where id = p_request_id and user_id = auth.uid() and status = 'pending';
  return found;
end;
$$;

revoke execute on function public.create_purchase_request(text, text) from public, anon;
revoke execute on function public.cancel_purchase_request(uuid) from public, anon;
grant execute on function public.create_purchase_request(text, text) to authenticated;
grant execute on function public.cancel_purchase_request(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 관리자 (service_role): 목록 / 완료(지급) / 반려
-- -----------------------------------------------------------------------------
create or replace function public.admin_purchase_requests(p_status text default null)
returns table (
  id uuid,
  user_id uuid,
  email text,
  product_label text,
  product_type text,
  plan text,
  credits integer,
  amount_krw integer,
  depositor_name text,
  status text,
  admin_note text,
  admin_email text,
  processed_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.user_id, u.email::text, r.product_label, r.product_type, r.plan, r.credits, r.amount_krw,
         r.depositor_name, r.status, r.admin_note, admin.email::text, r.processed_at, r.created_at
  from credit_purchase_requests r
  join auth.users u on u.id = r.user_id
  left join auth.users admin on admin.id = r.processed_by
  where p_status is null or r.status = p_status
  order by (r.status = 'pending') desc, r.created_at desc
  limit 200
$$;

create or replace function public.admin_complete_purchase_request(p_request_id uuid, p_admin_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req credit_purchase_requests%rowtype;
  v_account credit_accounts%rowtype;
  v_balance integer;
  v_expires timestamptz;
begin
  select * into v_req from credit_purchase_requests where id = p_request_id for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'request_not_pending: %', v_req.status;
  end if;

  v_balance := credit_prepare(v_req.user_id);

  if v_req.product_type = 'plan' then
    select * into v_account from credit_accounts where user_id = v_req.user_id;
    -- 같은 요금제 이용 중이면 남은 기간에 이어서 연장, 아니면 지금부터 1개월
    v_expires := case
      when v_account.plan = v_req.plan and v_account.plan_expires_at > now() then v_account.plan_expires_at
      else now()
    end + interval '1 month';
    update credit_accounts set plan = v_req.plan, plan_expires_at = v_expires where user_id = v_req.user_id;
  end if;

  insert into credit_ledger (user_id, delta, reason, ref_key, memo, created_by)
  values (
    v_req.user_id, v_req.credits, 'purchase', 'purchase:' || v_req.id,
    v_req.product_label || ' · ' || v_req.amount_krw || '원 · ' || v_req.depositor_name, p_admin_id
  );

  update credit_purchase_requests
  set status = 'completed', admin_note = nullif(trim(coalesce(p_note, '')), ''),
      processed_by = p_admin_id, processed_at = now()
  where id = p_request_id;

  return jsonb_build_object(
    'balance', v_balance + v_req.credits,
    'credits', v_req.credits,
    'planExpiresAt', v_expires
  );
end;
$$;

create or replace function public.admin_reject_purchase_request(p_request_id uuid, p_admin_id uuid, p_note text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(trim(p_note), '') = '' then
    raise exception 'note_required';
  end if;
  update credit_purchase_requests
  set status = 'rejected', admin_note = trim(p_note), processed_by = p_admin_id, processed_at = now()
  where id = p_request_id and status = 'pending';
  return found;
end;
$$;

-- 관리자 요금제 변경 (재정의): 유료 요금제는 1개월 이용권으로 설정
create or replace function public.admin_set_plan(
  p_user_id uuid,
  p_plan text,
  p_top_up boolean,
  p_admin_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
  v_old_plan text;
  v_top_up integer;
begin
  if p_plan not in ('free', 'starter', 'pro', 'business') then
    raise exception 'invalid_plan';
  end if;

  v_balance := credit_prepare(p_user_id);
  select plan into v_old_plan from credit_accounts where user_id = p_user_id;
  update credit_accounts
  set plan = p_plan,
      plan_expires_at = case when p_plan = 'free' then null else now() + interval '1 month' end
  where user_id = p_user_id;

  if p_top_up then
    v_top_up := greatest(0, plan_monthly_credits(p_plan) - v_balance);
    if v_top_up > 0 then
      insert into credit_ledger (user_id, delta, reason, ref_key, memo, created_by)
      values (
        p_user_id, v_top_up, 'plan_change', 'plan_change:' || gen_random_uuid(),
        v_old_plan || ' → ' || p_plan, p_admin_id
      );
      v_balance := v_balance + v_top_up;
    end if;
  end if;

  return v_balance;
end;
$$;

revoke execute on function public.admin_purchase_requests(text) from public, anon, authenticated;
revoke execute on function public.admin_complete_purchase_request(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.admin_reject_purchase_request(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.admin_set_plan(uuid, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.admin_purchase_requests(text) to service_role;
grant execute on function public.admin_complete_purchase_request(uuid, uuid, text) to service_role;
grant execute on function public.admin_reject_purchase_request(uuid, uuid, text) to service_role;
grant execute on function public.admin_set_plan(uuid, text, boolean, uuid) to service_role;

notify pgrst, 'reload schema';
