import "server-only"

import { notFound } from "next/navigation"
import type { SupabaseClient, User } from "@supabase/supabase-js"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

/** ADMIN_EMAILS(쉼표 구분)에 등록된 이메일만 관리자다 */
export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false
  const admins = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  return admins.includes(email.toLowerCase())
}

export interface AdminContext {
  user: User
  /** RLS 를 우회하는 service_role 클라이언트. 관리자 확인 뒤에만 만든다 */
  admin: SupabaseClient
}

/**
 * 관리자 화면·서버 액션 진입점. 관리자가 아니면 존재를 숨기기 위해 404.
 * service_role 키가 없으면 관리 기능을 쓸 수 없으므로 에러.
 */
export async function requireAdmin(): Promise<AdminContext> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user || !isAdminEmail(data.user.email)) notFound()

  const admin = createAdminClient()
  if (!admin) throw new Error("SUPABASE_SERVICE_ROLE_KEY 가 없어 관리자 기능을 사용할 수 없습니다.")
  return { user: data.user, admin }
}
