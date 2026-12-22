-- =============================================================================
-- 관리자 목록 (기존 ADMIN_EMAILS 환경 변수 대체)
-- =============================================================================
-- - 등록된 계정은 /admin 화면에 접근할 수 있고 크레딧이 차감되지 않는다.
-- - 이메일은 바뀔 수 있으므로 auth.users 의 id 로 관리한다.
-- - 사용자는 본인이 관리자인지만 조회할 수 있다. 추가·삭제는 SQL Editor 또는 service_role 로만 한다.
-- 여러 번 실행해도 안전합니다.
--
-- 추가: insert into public.blogai_admins (user_id)
--       select id from auth.users where email = '이메일' on conflict do nothing;
-- 삭제: delete from public.blogai_admins
--       where user_id = (select id from auth.users where email = '이메일');

create table if not exists public.blogai_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.blogai_admins enable row level security;

-- Supabase 기본 권한이 쓰기까지 열어 두므로 조회만 남긴다
revoke all on public.blogai_admins from public, anon, authenticated;
grant select on public.blogai_admins to authenticated;
grant select, insert, delete on public.blogai_admins to service_role;

drop policy if exists "blogai_admins_select_own" on public.blogai_admins;
create policy "blogai_admins_select_own" on public.blogai_admins
  for select to authenticated using (user_id = auth.uid());

notify pgrst, 'reload schema';
