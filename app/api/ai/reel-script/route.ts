import { createStepRoute } from "@/lib/api/step-route"
import { actionCharge } from "@/lib/credits/server"
import { generateReelScript } from "@/lib/pipeline/reel"
import { reelScriptRequestSchema } from "@/lib/validation"

export const maxDuration = 300

/** 네이버 클립(숏폼) 모션그래픽 대본 생성 */
export const POST = createStepRoute(
  reelScriptRequestSchema,
  (ctx, body) => generateReelScript(ctx, body.instruction ?? null),
  { credits: (body) => actionCharge("reel_script", body.contentId) },
)
