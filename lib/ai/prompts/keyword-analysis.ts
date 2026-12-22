import type { PromptParts } from "@/lib/ai/client"
import {
  EDITOR_PRINCIPLES,
  bulletList,
  describeContentType,
  formatProductFacts,
  type ProductFacts,
} from "@/lib/ai/prompts/shared"
import type { ContentType, ProductAnalysis } from "@/types"

export interface KeywordAnalysisPromptInput {
  product: ProductFacts
  analysis: ProductAnalysis
  contentType: ContentType
  mainKeywordInput: string | null
  targetReader: string | null
}

export function createKeywordAnalysisPrompt(input: KeywordAnalysisPromptInput): PromptParts {
  const fixedKeyword = input.mainKeywordInput?.trim()
  return {
    instructions: `
${EDITOR_PRINCIPLES}

[작업]
네이버 검색 사용자 관점에서 이 상품과 관련된 블로그 글의 키워드와 검색 의도를 분석한다.

- mainKeyword: 실제 사용자가 네이버에서 검색할 법한 자연스러운 메인 키워드 1개 (2~4어절, 브랜드명 남용 금지)
  * 방문자가 적은 블로그도 노출을 노려 볼 수 있게 '상황·대상·공간·고민 + 상품군' 으로 좁힌 키워드를 고른다.
  * "가습기 추천", "무선 청소기" 처럼 넓은 키워드는 대형 블로그·광고와 경쟁하므로 피한다. 예: "원룸 가습기 추천", "아기방 가습기 소음"
  * 아무도 검색하지 않을 만큼 길거나 어색한 문장은 피하고, 이 상품이 실제로 답이 되는 검색어여야 한다.
${fixedKeyword ? `  * 사용자가 메인 키워드를 "${fixedKeyword}" 로 지정했다. 반드시 이 값을 그대로 mainKeyword 로 사용한다.` : ""}
- alternativeKeywords: mainKeyword 를 대신할 수 있는 후보 4개. 실제 검색 비율을 비교해 이 중 하나가 메인 키워드가 될 수 있다.
  * mainKeyword 와 검색 의도와 독자가 같아서, 바꿔 써도 아래 항목이 모두 그대로 맞아야 한다.
  * 사람들이 실제로 다르게 입력할 법한 표현으로 바꾼다 (다른 상황어, 다른 상품군 이름, 어순). 조사나 띄어쓰기만 바꾸지 않는다.
  * mainKeyword 만큼 좁은 2~4어절로 쓴다. 상품군만 남긴 넓은 키워드와 브랜드명은 넣지 않는다.
- secondaryKeywords: 함께 쓰기 좋은 보조 키워드 4~6개
- longtailKeywords: 구체적인 상황이 담긴 롱테일 키워드 5~8개 (예: "작은 방 가습기 소음 적은")
- searchIntent: 이 키워드로 검색하는 사람이 실제로 알고 싶은 것 (1~2문장)
- searchIntentType: informational(정보 탐색) / commercial(구매 전 비교·검토) / transactional(구매 직전)
- targetReader: 이 글의 핵심 독자 1문장
- userQuestions: 검색 사용자가 가질 법한 질문 5~7개. "어떤 게 좋나요?" 처럼 뻔한 질문 말고, 글에서 구체적으로 답할 수 있는 질문으로 쓴다.
- articleAngles: 글을 풀어갈 수 있는 관점 3~5개. 흔한 "추천 이유 정리" 말고 상황별 선택, 흔한 실수, 유형 비교처럼 서로 다른 관점으로 쓴다.

[주의]
- 검색량 수치를 지어내지 않는다. 수치 데이터가 없으므로 언급하지 않는다.
- 키워드는 자연스러운 한국어 검색어 형태로 작성한다.
`.trim(),
    input: `
${formatProductFacts(input.product)}

[상품 분석 결과]
- 예상 구매자:
${bulletList(input.analysis.targetUsers)}
- 구매 동기:
${bulletList(input.analysis.purchaseMotivations)}
- 구매 시 고민:
${bulletList(input.analysis.concerns)}
- 활용 상황:
${bulletList(input.analysis.useCases)}

[콘텐츠 유형] ${describeContentType(input.contentType)}
[사용자가 지정한 타깃 독자] ${input.targetReader || "(미지정)"}
`.trim(),
  }
}
