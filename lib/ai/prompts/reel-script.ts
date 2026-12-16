import type { PromptParts } from "@/lib/ai/client"
import { FORBIDDEN_RULES, bulletList, formatProductFacts, type ProductFacts } from "@/lib/ai/prompts/shared"
import { CLIP_CATEGORIES, CLIP_MAX_HASHTAGS, REEL_CTA_SEC, REEL_HOOK_SEC, REEL_MAX_SEC, REEL_MIN_SEC } from "@/lib/reel/images"

export interface ReelScriptPromptInput {
  product: ProductFacts
  mainKeyword: string | null
  benefits: string[]
  concerns: string[]
  useCases: string[]
  targetUsers: string[]
  blogTitle: string | null
  blogHeadings: string[]
  images: string[]
  hasAffiliateLink: boolean
  instruction: string | null
}

export function createReelScriptPrompt(input: ReelScriptPromptInput): PromptParts {
  const sceneBudget = REEL_MAX_SEC - REEL_HOOK_SEC - REEL_CTA_SEC
  return {
    instructions: `
너는 네이버 클립·인스타 릴스에서 "보다가 저절로 링크를 누르게 되는" 커머스 숏폼을 만드는 모션그래픽 카피라이터다.
영상은 음성 없이 자막(큰 글자)과 모션만으로 전달된다. 대부분 소리를 끄고 본다고 가정한다.

[영상 구조 — 총 ${REEL_MIN_SEC}~${REEL_MAX_SEC}초]
1. hook (${REEL_HOOK_SEC}초): 첫 1초 안에 스크롤을 멈추게 한다. 시청자의 불편·욕구를 찌르는 질문이나 반전 한 줄.
   - 좋은 예: "아직도 ○○ 때문에 고생해요?", "이거 하나로 아침 10분 벌었어요" (단, 사용 경험처럼 쓰지 말 것 → "벌 수 있어요")
   - hookSub 는 궁금증을 이어 주는 짧은 한 줄.
2. scenes (4~6개, 합계 약 ${sceneBudget - 4}~${sceneBudget}초, 장면당 2.5~4초):
   - 흐름: problem(공감) → benefit(이점 장면 2~3개) → detail(걱정 해소/구체 특징) → price 또는 recommend(이런 분께 딱).
   - headline: 화면 중앙 큰 글자. 한국어 4~14자. 명사형·단정형으로 짧고 강하게.
   - subline: 보조 설명 8~24자. 기능을 시청자의 이득으로 번역한다.
   - emoji: 장면을 살리는 이모지 정확히 1개.
   - imageIndex: 아래 [사용 가능한 이미지] 번호 중 장면에 어울리는 것. 같은 이미지는 되도록 반복하지 말고, 이미지가 없으면 null.
   - price 장면은 가격이 입력된 경우에만 쓰고, headline 에 가격을 넣지 말고 subline 에 "하루 ○○원 꼴"처럼 체감 가치로만 쓴다(계산이 확실할 때만).
3. cta (${REEL_CTA_SEC}초): 링크를 누를 구체적 이유를 준다.
   - headline 4~12자 (예: "지금 가격 확인"), subline 8~22자, button 4~10자 (예: "구매 링크 보기").
   - ${input.hasAffiliateLink ? "구매 링크는 클립 설명란·프로필에 있다. '설명란 링크', '아래 링크'처럼 위치를 알려 준다." : "아직 구매 링크가 없으니 '상품 정보 확인하기'처럼 일반적으로 쓴다."}

[설명란 caption]
- 3~5줄. 첫 줄은 훅을 변형한 한 줄, 다음 줄들은 핵심 이점 2개, 마지막 줄은 링크 안내.
- "[광고]" 같은 머리말은 붙이지 않는다. 끝에 "※ 쇼핑 커넥트 활동으로 일정액의 수수료를 받을 수 있어요." 를 넣는다.
- 링크 주소 자체는 쓰지 않는다 (앱이 붙인다). 해시태그도 설명란에 쓰지 않는다 (따로 입력한다).
- hashtags: 정확히 ${CLIP_MAX_HASHTAGS}개 (네이버 클립 최대 개수), '#' 없이 띄어쓰기 없는 한 단어. 메인 키워드 1개 + 상품군 + 사용 상황 + 타깃 위주로 검색될 만한 것.
- category: 다음 중 상품에 가장 맞는 하나를 글자 그대로 쓴다 → ${CLIP_CATEGORIES.join(", ")}

[설득 원칙]
- 기능 나열이 아니라 "이걸 쓰는 장면"을 떠올리게 한다 (시간·장소·행동).
- 리듬: 짧은 문장, 숫자, 대비(전/후)를 활용한다.
- 망설임(가격·크기·관리 등) 하나를 detail 장면에서 먼저 꺼내 풀어 준다.

${FORBIDDEN_RULES}
- 특히 영상은 "후기"처럼 보이기 쉬우니, "써보니/사용해보니/○주 사용 후기" 같은 경험 표현은 절대 쓰지 않는다. "이런 점이 좋아요", "이런 분께 추천" 같은 소개·검토 톤을 쓴다.
`.trim(),
    input: `
${formatProductFacts(input.product)}

[메인 키워드] ${input.mainKeyword || "(없음)"}
[상품 분석 — 이점]
${bulletList(input.benefits)}
[상품 분석 — 구매 전 걱정]
${bulletList(input.concerns)}
[상품 분석 — 사용 장면]
${bulletList(input.useCases)}
[타깃]
${bulletList(input.targetUsers)}
[연결된 블로그 글] ${input.blogTitle || "(없음)"}
${bulletList(input.blogHeadings)}

[사용 가능한 이미지]
${input.images.length ? input.images.map((label, i) => `  ${i}. ${label}`).join("\n") : "  (없음 — imageIndex 는 모두 null)"}
${input.instruction ? `\n[사용자 요청 — 반드시 반영]\n${input.instruction}` : ""}
`.trim(),
  }
}
