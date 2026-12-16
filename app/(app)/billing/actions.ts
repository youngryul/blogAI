"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { PRODUCTS } from "@/lib/credits/plans"
import { getDepositAccount } from "@/lib/credits/deposit"
import { createClient } from "@/lib/supabase/server"

export interface PurchaseActionState {
  ok: boolean
  message: string | null
}

const requestSchema = z.object({
  productKey: z.enum(PRODUCTS.map((p) => p.key) as [string, ...string[]]),
  depositorName: z.string().trim().min(1, "입금자명을 입력하세요.").max(30, "입금자명은 30자까지 입력할 수 있어요."),
})

function toMessage(raw: string): string {
  if (raw.includes("too_many_pending")) return "입금 확인 중인 신청이 3건 있어요. 처리된 뒤 다시 신청해 주세요."
  if (raw.includes("invalid_product")) return "알 수 없는 상품입니다."
  if (raw.includes("invalid_depositor_name")) return "입금자명을 확인해 주세요."
  return raw
}

/** 구매 신청. 금액·지급량은 DB 의 상품 정의로 정해진다 */
export async function requestPurchase(_prev: PurchaseActionState, formData: FormData): Promise<PurchaseActionState> {
  if (!getDepositAccount()) return { ok: false, message: "입금 계좌가 아직 설정되지 않았습니다." }

  const parsed = requestSchema.safeParse({
    productKey: formData.get("productKey"),
    depositorName: formData.get("depositorName"),
  })
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "입력값을 확인하세요." }

  const supabase = await createClient()
  const { error } = await supabase.rpc("create_purchase_request", {
    p_product_key: parsed.data.productKey,
    p_depositor_name: parsed.data.depositorName,
  })
  if (error) return { ok: false, message: toMessage(error.message) }

  revalidatePath("/billing")
  return { ok: true, message: "신청이 접수됐어요. 입금이 확인되면 크레딧이 지급됩니다." }
}

export async function cancelPurchase(requestId: string): Promise<PurchaseActionState> {
  if (!z.uuid().safeParse(requestId).success) return { ok: false, message: "잘못된 요청입니다." }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("cancel_purchase_request", { p_request_id: requestId })
  if (error) return { ok: false, message: error.message }
  if (!data) return { ok: false, message: "이미 처리된 신청이라 취소할 수 없어요." }
  revalidatePath("/billing")
  return { ok: true, message: "신청을 취소했어요." }
}
