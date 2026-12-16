"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireAdmin } from "@/lib/admin/auth"

export interface PurchaseAdminResult {
  ok: boolean
  message: string
}

function toMessage(raw: string): string {
  const notPending = raw.match(/request_not_pending: (\w+)/)
  if (notPending) return `이미 처리된 신청입니다. (${notPending[1]})`
  if (raw.includes("request_not_found")) return "신청을 찾을 수 없습니다."
  if (raw.includes("note_required")) return "반려 사유를 입력하세요."
  return raw
}

function refresh() {
  revalidatePath("/admin/purchases")
  revalidatePath("/admin/credits")
}

/** 입금 확인 → 크레딧 지급(요금제면 이용 기간도 설정) */
export async function completePurchase(requestId: string, note: string): Promise<PurchaseAdminResult> {
  const { user, admin } = await requireAdmin()
  if (!z.uuid().safeParse(requestId).success) return { ok: false, message: "잘못된 요청입니다." }

  const { data, error } = await admin.rpc("admin_complete_purchase_request", {
    p_request_id: requestId,
    p_admin_id: user.id,
    p_note: note.trim().slice(0, 200),
  })
  if (error) return { ok: false, message: toMessage(error.message) }

  refresh()
  const result = data as { balance: number; credits: number }
  return { ok: true, message: `${result.credits.toLocaleString()} 크레딧을 지급했습니다. 현재 잔액 ${result.balance.toLocaleString()}` }
}

/** 반려 (사유 필수 — 사용자 신청 내역에 표시된다) */
export async function rejectPurchase(requestId: string, note: string): Promise<PurchaseAdminResult> {
  const { user, admin } = await requireAdmin()
  if (!z.uuid().safeParse(requestId).success) return { ok: false, message: "잘못된 요청입니다." }

  const { data, error } = await admin.rpc("admin_reject_purchase_request", {
    p_request_id: requestId,
    p_admin_id: user.id,
    p_note: note.trim().slice(0, 200),
  })
  if (error) return { ok: false, message: toMessage(error.message) }
  if (!data) return { ok: false, message: "이미 처리된 신청입니다." }

  refresh()
  return { ok: true, message: "신청을 반려했습니다." }
}
