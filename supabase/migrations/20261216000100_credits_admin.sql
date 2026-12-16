-- =============================================================================
-- 크레딧 관리자 기능 (service_role 전용)
-- =============================================================================
-- - 관리자 화면은 서버에서 service_role 클라이언트로만 이 함수들을 호출한다.
-- - 같은 Supabase 프로젝트를 다른 서비스와 공유하므로, 사용자 목록은 auth.users 전체가 아니라
--   이 앱을 한 번이라도 쓴 사용자(credit_accounts 행이 있는 사용자)로 한정한다.
-- 여러 번 실행해도 안전합니다.

alter table public.credit_ledger add column if not exists memo text;
alter table public.credit_ledger add column if not exists created_by uuid references auth.users (id) on delete set null;

-- -----------------------------------------------------------------------------
-- 사용자별 요금제·잔액·이번 달 사용량
-- -----------------------------------------------------------------------------
create or replace function public.admin_credit_overview(p_search text default null)
returns table (
  user_id uuid,
  email text,
  plan text,
  balance integer,
  used_this_month integer,
  joined_at timestamptz,
  last_activity_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    a.user_id,
    u.email::text,
    a.plan,
    coalesce(sum(l.delta), 0)::integer as balance,
    coalesce(-sum(l.delta) filter (
      where l.delta < 0
        and l.created_at >= date_trunc('month', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
    ), 0)::integer as used_this_month,
    a.created_at as joined_at,
    max(l.created_at) as last_activity_at
  from credit_accounts a
  join auth.users u on u.id = a.user_id
  left join credit_ledger l on l.user_id = a.user_id
  where p_search is null or p_search = '' or u.email ilike '%' || p_search || '%'
  group by a.user_id, u.email, a.plan, a.created_at
  order by max(l.created_at) desc nulls last
  limit 200
$$;

-- -----------------------------------------------------------------------------
-- 최근 원장 내역 (특정 사용자 또는 전체)
-- -----------------------------------------------------------------------------
create or replace function public.admin_credit_ledger(p_user_id uuid default null, p_limit integer default 50)
returns table (
  id uuid,
  user_id uuid,
  email text,
  delta integer,
  reason text,
  memo text,
  admin_email text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select l.id, l.user_id, u.email::text, l.delta, l.reason, l.memo, admin.email::text, l.created_at
  from credit_ledger l
  join auth.users u on u.id = l.user_id
  left join auth.users admin on admin.id = l.created_by
  where l.delta <> 0 and (p_user_id is null or l.user_id = p_user_id)
  order by l.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 500)
$$;

-- -----------------------------------------------------------------------------
-- 크레딧 수동 지급(+)/회수(-). 잔액이 음수가 되는 회수는 거부한다. 반환: 조정 후 잔액
-- -----------------------------------------------------------------------------
create or replace function public.admin_adjust_credits(
  p_user_id uuid,
  p_delta integer,
  p_memo text,
  p_admin_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  if p_delta is null or p_delta = 0 then
    raise exception 'invalid_delta';
  end if;
  if coalesce(trim(p_memo), '') = '' then
    raise exception 'memo_required';
  end if;

  v_balance := credit_prepare(p_user_id);
  if v_balance + p_delta < 0 then
    raise exception 'insufficient_balance: %', v_balance;
  end if;

  insert into credit_ledger (user_id, delta, reason, ref_key, memo, created_by)
  values (p_user_id, p_delta, 'adjust', 'adjust:' || gen_random_uuid(), trim(p_memo), p_admin_id);

  return v_balance + p_delta;
end;
$$;

-- -----------------------------------------------------------------------------
-- 요금제 변경. p_top_up 이면 새 요금제 월 크레딧까지 바로 채워 준다 (업그레이드 직후 사용 가능하게)
-- -----------------------------------------------------------------------------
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
  update credit_accounts set plan = p_plan where user_id = p_user_id;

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

revoke execute on function public.admin_credit_overview(text) from public, anon, authenticated;
revoke execute on function public.admin_credit_ledger(uuid, integer) from public, anon, authenticated;
revoke execute on function public.admin_adjust_credits(uuid, integer, text, uuid) from public, anon, authenticated;
revoke execute on function public.admin_set_plan(uuid, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.admin_credit_overview(text) to service_role;
grant execute on function public.admin_credit_ledger(uuid, integer) to service_role;
grant execute on function public.admin_adjust_credits(uuid, integer, text, uuid) to service_role;
grant execute on function public.admin_set_plan(uuid, text, boolean, uuid) to service_role;

notify pgrst, 'reload schema';
