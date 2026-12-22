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
1. hook (${REEL_HOOK_SEC}초): 첫 화면이 곧 썸네일이다. 한눈에 읽히는 8~18자 한 줄로 스크롤을 멈추게 한다.
   - "아직도 ○○ 때문에 고생해요?" 같은 흔한 틀은 피하고, 이 상품이 필요한 '구체적인 순간'이나 '의외의 기준'을 말한다.
   - 좋은 예: "침대 옆 가습기, 소음부터 보세요", "설거지 줄이려면 이 구조예요"
   - hookSub 는 이 영상에서 알게 될 것을 6~18자로 예고한다. 영상에서 실제로 답하는 내용만 쓴다.
   - hookImageIndex: 상품을 쓰는 장면이 가장 잘 드러나는 이미지 번호. 흰 배경 상품 사진보다 사용 장면을 우선한다. 이미지가 없으면 null.
2. scenes (4~5개, 합계 약 ${sceneBudget - 4}~${sceneBudget}초, 장면당 2.5~4초):
   - 첫 장면에서 바로 상품과 가장 큰 이점을 보여 준다. 불편 이야기는 훅에서 끝내고 길게 끌지 않는다 (problem 장면은 꼭 필요할 때만 1개).
   - 흐름 예: benefit(가장 큰 이점) → benefit(쓰는 장면) → detail(살 때 걸리는 걱정 하나를 꺼내 답하기) → recommend(이런 상황이면 잘 맞음) 또는 price.
     상품에 따라 순서와 구성을 바꾼다. 영상마다 틀이 똑같으면 양산형으로 보인다.
   - 장면마다 새로운 정보가 하나씩 있어야 한다. 앞 장면을 말만 바꿔 반복하지 않는다.
   - 시청자가 사지 않더라도 얻어 가는 것(고르는 기준, 확인할 점)을 최소 한 장면에 넣는다.
   - headline: 화면에 뜨는 큰 글자. 한국어 4~14자. "간편해요", "좋아요" 같은 막연한 말 대신 무엇이 어떻게 달라지는지 쓴다.
     * 나쁜 예: "편리한 사용" / 좋은 예: "한 손으로 물 채우기"
   - subline: 보조 설명 8~24자. 기능을 시청자의 이득이나 사용 장면으로 번역한다.
   - emoji: 장면을 살리는 이모지 정확히 1개.
   - imageIndex: 아래 [사용 가능한 이미지] 번호 중 headline 내용이 실제로 보이는 것. 같은 이미지는 되도록 반복하지 말고, 이미지가 없으면 null.
   - price 장면은 가격이 입력된 경우에만 쓰고, headline 에 가격을 넣지 말고 subline 에 "하루 ○○원 꼴"처럼 체감 가치로만 쓴다(계산이 확실할 때만).
3. cta (${REEL_CTA_SEC}초): 링크에서 무엇을 확인할 수 있는지 알려 준다.
   - headline 4~12자 (예: "내 방에 맞을까?"), subline 8~22자 (예: "크기·옵션은 링크에서 확인"), button 4~10자 (예: "구매 링크 보기").
   - ${input.hasAffiliateLink ? "구매 링크는 클립 설명란에 있다. '설명란 링크'처럼 위치를 알려 준다." : "아직 구매 링크가 없으니 '상품 정보 확인하기'처럼 일반적으로 쓴다."}

[설명란 caption]
- 3~5줄. 첫 줄은 메인 키워드가 자연스럽게 들어간 한 줄 요약, 다음 줄들은 영상에 못 담은 구체적인 정보 1~2개, 마지막 줄은 링크 안내.
- 다른 상품 영상에 그대로 붙여도 말이 되는 문구는 쓰지 않는다.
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
