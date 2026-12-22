import "server-only"

import { generateStructured } from "@/lib/ai/client"
import { createReelScriptPrompt, toProductFacts } from "@/lib/ai/prompts"
import { reelScriptSchema, type ReelScript } from "@/lib/ai/schemas"
import { loadContentBundle } from "@/lib/data/contents"
import {
  CLIP_CATEGORIES,
  REEL_CTA_SEC,
  REEL_HOOK_SEC,
  REEL_MAX_SEC,
  REEL_MIN_SEC,
  cleanClipCaption,
  normalizeClipHashtags,
  reelImageList,
} from "@/lib/reel/images"
import type { StepContext } from "@/lib/pipeline/steps"

const EXPERIENCE = /(써\s?보니|사용해\s?보니|써봤|사용해봤|직접\s?사용|사용\s?후기|\d+\s?(일|주|개월|달)\s?(사용|써))/

/** 숏폼(네이버 클립) 대본 생성. 결과는 저장하지 않고 돌려준다 (브라우저가 보관·편집·렌더링). */
export async function generateReelScript(ctx: StepContext, instruction: string | null): Promise<ReelScript> {
  const bundle = await loadContentBundle(ctx.supabase, ctx.contentId)
  const { product, productAnalysis, keywordAnalysis, content, sections } = bundle
  const images = reelImageList(product, sections)
  const analysis = productAnalysis?.result

  const script = await generateStructured({
    ctx,
    action: "reel_script",
    schema: reelScriptSchema,
    schemaName: "reel_script",
    prompt: createReelScriptPrompt({
      product: toProductFacts(product),
      mainKeyword: keywordAnalysis?.main_keyword ?? content.main_keyword_input ?? null,
      benefits: analysis?.mainBenefits ?? product.features ?? [],
      concerns: analysis?.concerns ?? [],
      useCases: analysis?.useCases ?? [],
      targetUsers: analysis?.targetUsers ?? [],
      blogTitle: content.title,
      blogHeadings: sections.map((s) => s.heading),
      images: images.map((i) => i.label),
      hasAffiliateLink: Boolean(product.affiliate_url?.trim()),
      instruction,
    }),
    mock: () => mockReelScript(product.name, images.length, product.price),
    validate: (value) => {
      const problems: string[] = []
      if (value.scenes.length < 3 || value.scenes.length > 7) problems.push("scenes 는 4~5개로 작성하세요.")
      const total = REEL_HOOK_SEC + REEL_CTA_SEC + value.scenes.reduce((sum, s) => sum + s.durationSec, 0)
      if (total < REEL_MIN_SEC - 1 || total > REEL_MAX_SEC + 1) {
        problems.push(`전체 길이가 ${total.toFixed(1)}초입니다. 장면 durationSec 합계를 조정해 ${REEL_MIN_SEC}~${REEL_MAX_SEC}초로 맞추세요.`)
      }
      const texts = [value.hook, value.hookSub, value.caption, ...value.scenes.flatMap((s) => [s.headline, s.subline])]
      if (texts.some((t) => EXPERIENCE.test(t))) problems.push("사용 경험 표현(써보니/사용 후기 등)을 빼고 소개·검토 톤으로 바꾸세요.")
      if (value.scenes.some((s) => s.headline.length > 18)) problems.push("headline 은 14자 이내로 줄이세요.")
      if (normalizeClipHashtags(value.hashtags).length < 3) problems.push("hashtags 를 5개 작성하세요.")
      return problems.length ? problems.join("\n") : null
    },
  })

  // 이미지 번호가 범위를 벗어나면 비운다
  const validIndex = (index: number | null) => (index != null && index >= 0 && index < images.length ? index : null)
  return {
    ...script,
    hookImageIndex: validIndex(script.hookImageIndex),
    hashtags: normalizeClipHashtags(script.hashtags),
    caption: cleanClipCaption(script.caption),
    category: (CLIP_CATEGORIES as readonly string[]).includes(script.category.trim()) ? script.category.trim() : "쇼핑",
    scenes: script.scenes.map((s) => ({
      ...s,
      imageIndex: validIndex(s.imageIndex),
    })),
  }
}

function mockReelScript(name: string, imageCount: number, price: number | null): ReelScript {
  const img = (i: number) => (imageCount ? i % imageCount : null)
  const short = name.length > 12 ? `${name.slice(0, 12)}…` : name
  return {
    hook: "아직도 이걸로 고민해요?",
    hookSub: `${short} 하나면 달라져요`,
    hookImageIndex: img(1),
    scenes: [
      { kind: "problem", headline: "매일 반복되는 불편", subline: "작은 스트레스가 쌓이고 있다면", emoji: "😩", imageIndex: img(0), durationSec: 3 },
      { kind: "benefit", headline: "간편함이 달라요", subline: "준비부터 정리까지 더 빠르게", emoji: "⚡", imageIndex: img(1), durationSec: 3.5 },
      { kind: "benefit", headline: "공간 걱정 끝", subline: "어디에 둬도 깔끔한 사이즈", emoji: "📦", imageIndex: img(2), durationSec: 3.5 },
      { kind: "detail", headline: "관리도 쉬워요", subline: "구매 전 걱정, 미리 확인했어요", emoji: "✅", imageIndex: img(3), durationSec: 3 },
      price
        ? { kind: "price", headline: "부담 없는 가격", subline: `${price.toLocaleString("ko-KR")}원대, 조건 확인해 보세요`, emoji: "💰", imageIndex: img(0), durationSec: 3 }
        : { kind: "recommend", headline: "이런 분께 딱", subline: "바쁜 일상을 줄이고 싶은 분", emoji: "👍", imageIndex: img(0), durationSec: 3 },
    ],
    cta: { headline: "지금 가격 확인", subline: "옵션·배송 조건은 수시로 바뀌어요", button: "구매 링크 보기" },
    caption: `아직도 이걸로 고민 중이라면?\n${name}, 핵심만 정리했어요.\n가격·옵션은 설명란 링크에서 확인하세요.\n※ 쇼핑 커넥트 활동으로 일정액의 수수료를 받을 수 있어요.`,
    hashtags: [name.replace(/\s+/g, ""), "추천템", "살림템", "꿀템", "쇼핑추천"],
    category: "쇼핑",
  }
}
