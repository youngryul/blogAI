"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireAdmin } from "@/lib/admin/auth"

export interface AdminActionState {
  ok: boolean
  message: string | null
}

const adjustSchema = z.object({
  userId: z.uuid(),
  delta: z.coerce.number().int().min(-100_000).max(100_000).refine((v) => v !== 0, "0 이 아닌 값을 입력하세요."),
  memo: z.string().trim().min(1, "사유를 입력하세요.").max(200),
})

const planSchema = z.object({
  userId: z.uuid(),
  plan: z.enum(["free", "starter", "pro", "business"]),
  topUp: z.boolean(),
})

/** DB 함수의 raise exception 메시지를 화면용 문구로 바꾼다 */
function toMessage(raw: string): string {
  const shortage = raw.match(/insufficient_balance: (-?\d+)/)
  if (shortage) return `보유 크레딧(${shortage[1]})보다 많이 회수할 수 없습니다.`
  if (raw.includes("memo_required")) return "사유를 입력하세요."
  if (raw.includes("invalid_plan")) return "알 수 없는 요금제입니다."
  return raw
}

export async function adjustCredits(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const { user, admin } = await requireAdmin()
  const parsed = adjustSchema.safeParse({
    userId: formData.get("userId"),
    delta: formData.get("delta"),
    memo: formData.get("memo"),
  })
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "입력값을 확인하세요." }

  const { userId, delta, memo } = parsed.data
  const { data, error } = await admin.rpc("admin_adjust_credits", {
    p_user_id: userId,
    p_delta: delta,
    p_memo: memo,
    p_admin_id: user.id,
  })
  if (error) return { ok: false, message: toMessage(error.message) }

  revalidatePath("/admin/credits")
  const verb = delta > 0 ? `${delta} 지급` : `${-delta} 회수`
  return { ok: true, message: `${verb}했습니다. 현재 잔액 ${Number(data).toLocaleString()}` }
}

export async function changePlan(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const { user, admin } = await requireAdmin()
  const parsed = planSchema.safeParse({
    userId: formData.get("userId"),
    plan: formData.get("plan"),
    topUp: formData.get("topUp") === "on",
  })
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "입력값을 확인하세요." }

  const { userId, plan, topUp } = parsed.data
  const { data, error } = await admin.rpc("admin_set_plan", {
    p_user_id: userId,
    p_plan: plan,
    p_top_up: topUp,
    p_admin_id: user.id,
  })
  if (error) return { ok: false, message: toMessage(error.message) }

  revalidatePath("/admin/credits")
  return { ok: true, message: `요금제를 변경했습니다. 현재 잔액 ${Number(data).toLocaleString()}` }
}
