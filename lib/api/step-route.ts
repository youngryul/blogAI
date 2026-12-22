import "server-only"

import type { z } from "zod"
import { isAdminUser } from "@/lib/admin/auth"
import { requireAuth } from "@/lib/api/auth"
import { handle, ok, parseBody } from "@/lib/api/http"
import { chargeCredits, refundCredits, type CreditCharge } from "@/lib/credits/server"
import { getContent } from "@/lib/data/contents"
import type { StepContext } from "@/lib/pipeline/steps"

export interface StepRouteOptions<B> {
  /** 이 요청에 차감할 크레딧. null 이면 차감하지 않는다 */
  credits?: (body: B) => CreditCharge | null
}

/**
 * AI 단계 Route Handler 팩토리.
 * 인증 → 바디 검증 → 콘텐츠 소유권 확인(RLS) → 크레딧 차감 → 단계 실행 → { data } 응답
 * 관리자는 차감을 건너뛴다. 단계가 실패하면 refundOnFailure 인 차감은 되돌린다.
 */
export function createStepRoute<S extends z.ZodType<{ contentId: string }>, R>(
  schema: S,
  run: (ctx: StepContext, body: z.infer<S>) => Promise<R>,
  options: StepRouteOptions<z.infer<S>> = {},
) {
  return handle(async (request: Request) => {
    const { supabase, user } = await requireAuth(request)
    const body = await parseBody(request, schema)
    // RLS 로 본인 콘텐츠만 조회된다. 없으면 404.
    await getContent(supabase, body.contentId)
    const ctx: StepContext = { supabase, userId: user.id, contentId: body.contentId }

    const charge = options.credits?.(body) ?? null
    const charged = charge && !(await isAdminUser(supabase, user.id)) ? await chargeCredits(supabase, charge) : false
    try {
      return ok(await run(ctx, body))
    } catch (error) {
      if (charge && charged && charge.refundOnFailure) await refundCredits(user.id, charge.key)
      throw error
    }
  })
}
