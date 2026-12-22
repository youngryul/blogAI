import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"
import { isAdminEmail } from "@/lib/admin/auth"
import { ApiError } from "@/lib/api/errors"
import { CREDIT_COSTS, type CreditReason, type CreditSummary } from "@/lib/credits/plans"
import { createAdminClient } from "@/lib/supabase/admin"

export interface CreditCharge {
  reason: CreditReason
  /** 중복 차감 방지 키. 같은 키는 한 번만 차감된다 */
  key: string
  contentId: string | null
  /** AI 작업이 실패하면 되돌릴지. 콘텐츠 단위 차감은 재시도가 무료라 환불하지 않는다 */
  refundOnFailure: boolean
}

/** 블로그 한 편 차감: 파이프라인 어느 단계에서 불려도 콘텐츠당 한 번만 차감된다 */
export function contentCharge(contentId: string): CreditCharge {
  return { reason: "content", key: `content:${contentId}`, contentId, refundOnFailure: false }
}

/** 재생성 같은 개별 작업 차감: 호출마다 새 키, 실패하면 환불 */
export function actionCharge(reason: CreditReason, contentId: string | null): CreditCharge {
  return { reason, key: `${reason}:${crypto.randomUUID()}`, contentId, refundOnFailure: true }
}

export function isCreditsEnabled(): boolean {
  return process.env.CREDITS_DISABLED !== "true"
}

/** 관리자 계정은 크레딧을 차감하지 않는다 */
export function hasUnlimitedCredits(email: string | null | undefined): boolean {
  return isAdminEmail(email)
}

interface ConsumeResult {
  charged: boolean
  insufficient: boolean
  balance: number
}

/** 크레딧 차감. 부족하면 402. 반환값은 실제로 새로 차감했는지 여부 */
export async function chargeCredits(supabase: SupabaseClient, charge: CreditCharge): Promise<boolean> {
  if (!isCreditsEnabled()) return false
  const amount = CREDIT_COSTS[charge.reason]
  const { data, error } = await supabase.rpc("consume_credits", {
    p_amount: amount,
    p_reason: charge.reason,
    p_ref_key: charge.key,
    p_content_id: charge.contentId,
  })
  if (error) throw new ApiError(500, `크레딧 차감에 실패했습니다: ${error.message}`)

  const result = data as ConsumeResult
  if (result.insufficient) {
    throw new ApiError(402, `크레딧이 부족합니다. (필요 ${amount} · 보유 ${result.balance}) 요금제·충전 메뉴에서 충전할 수 있어요.`, {
      code: "insufficient_credits",
      required: amount,
      balance: result.balance,
    })
  }
  return result.charged
}

/** 실패한 작업의 차감을 되돌린다. 환불은 service_role 로만 가능하다. 실패해도 원래 에러를 가리지 않는다 */
export async function refundCredits(userId: string, key: string): Promise<void> {
  const admin = createAdminClient()
  if (!admin) {
    console.warn("[credits] SUPABASE_SERVICE_ROLE_KEY 가 없어 환불하지 못했습니다:", key)
    return
  }
  const { error } = await admin.rpc("refund_credits", { p_user_id: userId, p_ref_key: key })
  if (error) console.warn("[credits] refund failed:", key, error.message)
}

/** 화면 표시용 잔액. 마이그레이션 전이거나 실패하면 null */
export async function getCreditSummary(
  supabase: SupabaseClient,
  email: string | null | undefined,
): Promise<CreditSummary | null> {
  if (!isCreditsEnabled()) return null
  const { data, error } = await supabase.rpc("get_credit_summary")
  if (error) {
    console.warn("[credits] summary failed:", error.message)
    return null
  }
  return { ...(data as Omit<CreditSummary, "unlimited">), unlimited: hasUnlimitedCredits(email) }
}
