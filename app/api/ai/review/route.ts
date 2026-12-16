import { createStepRoute } from "@/lib/api/step-route"
import { actionCharge, contentCharge } from "@/lib/credits/server"
import { runReview } from "@/lib/pipeline/steps"
import { reviewRequestSchema } from "@/lib/validation"

export const maxDuration = 300

/**
 * STEP 9. 콘텐츠 검수
 * - mode=optimize: 검수 + 개선본 자동 적용 (파이프라인 기본)
 * - mode=evaluate: 현재 글 평가만 (에디터 재검수)
 * 크레딧: 파이프라인 검수(단계 기록)는 콘텐츠 크레딧에 포함, 에디터에서 다시 돌리는 검수는 회당 차감
 */
const tracksStep = (body: { mode: "optimize" | "evaluate"; trackStep?: boolean }) =>
  body.trackStep ?? body.mode === "optimize"

export const POST = createStepRoute(
  reviewRequestSchema,
  (ctx, body) => runReview(ctx, { mode: body.mode, trackStep: tracksStep(body) }),
  {
    credits: (body) => (tracksStep(body) ? contentCharge(body.contentId) : actionCharge("review", body.contentId)),
  },
)
