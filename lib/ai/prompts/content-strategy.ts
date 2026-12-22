import type { PromptParts } from "@/lib/ai/client"
import {
  EDITOR_PRINCIPLES,
  FORBIDDEN_RULES,
  bulletList,
  describeContentType,
  describeLength,
  formatProductFacts,
  type ProductFacts,
} from "@/lib/ai/prompts/shared"
import type { ContentType, KeywordAnalysis, LengthOption, ProductAnalysis } from "@/types"

export interface ContentStrategyPromptInput {
  product: ProductFacts
  analysis: ProductAnalysis
  keywords: KeywordAnalysis
  contentType: ContentType
  lengthOption: LengthOption
  targetChars: number
  sectionCount: number
  imageCount: number
  targetReader: string | null
  brandTone: string | null
}

export function createContentStrategyPrompt(input: ContentStrategyPromptInput): PromptParts {
  return {
    instructions: `
${EDITOR_PRINCIPLES}

${FORBIDDEN_RULES}

[작업]
상품 분석과 키워드 분석을 바탕으로 블로그 글의 콘텐츠 전략과 섹션 구성을 설계한다.

- primaryAngle: 글의 핵심 관점 1문장
- targetReader: 핵심 독자 1문장
- readerProblem: 독자가 검색한 이유가 되는 문제/고민
- articleGoal: 글을 다 읽은 독자가 얻어야 하는 것
- recommendedLength: 권장 본문 글자 수 (정수, 목표치 ${input.targetChars} 근처)
- recommendedImageCount: 권장 이미지 수 (정수, 기본 ${input.imageCount})
- sectionPlan: 본문 섹션 ${input.sectionCount}개 내외. 각 섹션은 heading(소제목 초안)과 purpose(이 섹션의 역할).
  * 도입(intro)과 마무리(conclusion)는 별도로 작성되므로 sectionPlan 에 넣지 않는다.
  * 각 섹션은 [키워드 분석]의 사용자 질문 중 하나 이상에 답한다. purpose 에 "어떤 질문에 답하고, 독자가 무엇을 얻어 가는지"를 적는다.
  * 기본 흐름: ① 검색 의도에 대한 핵심 답 → ② 고르는 기준·확인 방법(직접 따라 할 수 있게) → ③ 그 기준에 비춰 본 이 상품 → ④ 구매 전 걱정·맞지 않는 경우 → ⑤ 상황별 결론 또는 자주 묻는 질문.
    이 순서를 그대로 베끼지 말고 상품과 검색 의도에 맞게 바꾼다. 글마다 구성이 똑같으면 비슷한 글로 취급된다.
  * 상품 소개는 늦어도 3번째 섹션 안에 둔다. 그 앞 섹션은 상품 이야기 없이도 쓸모 있는 정보여야 한다.
  * 상품 장점만 나열하는 섹션은 최대 1개. 같은 내용을 다른 말로 반복하는 섹션을 만들지 않는다.
  * 마지막 섹션은 독자가 자기 상황에 맞춰 결정을 내리게 돕고 링크로 이어지는 성격이 좋다.
`.trim(),
    input: `
${formatProductFacts(input.product)}

[상품 분석]
- 장점:
${bulletList(input.analysis.mainBenefits)}
- 고민 포인트:
${bulletList(input.analysis.concerns)}
- 활용 상황:
${bulletList(input.analysis.useCases)}

[키워드 분석]
- 메인 키워드: ${input.keywords.mainKeyword}
- 보조 키워드: ${input.keywords.secondaryKeywords.join(", ")}
- 검색 의도(${input.keywords.searchIntentType}): ${input.keywords.searchIntent}
- 사용자 질문:
${bulletList(input.keywords.userQuestions)}
- 가능한 관점:
${bulletList(input.keywords.articleAngles)}

[글 설정]
- 콘텐츠 유형: ${describeContentType(input.contentType)}
- 글 길이: ${describeLength(input.lengthOption, input.targetChars)}
- 타깃 독자(사용자 지정): ${input.targetReader || "(미지정)"}
- 브랜드 톤: ${input.brandTone || "친근하고 차분한 정보 전달형"}
`.trim(),
  }
}
