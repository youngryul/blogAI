import type { PromptParts } from "@/lib/ai/client"
import { bulletList, describeContentType } from "@/lib/ai/prompts/shared"
import type { ContentStrategy, ContentType, KeywordAnalysis } from "@/types"

export interface TitlePromptInput {
  productName: string
  price?: number | null
  keywords: KeywordAnalysis
  strategy: ContentStrategy
  contentType: ContentType
  count: number
}

export function createTitlePrompt(input: TitlePromptInput): PromptParts {
  return {
    instructions: `
너는 네이버 블로그 검색 결과에서 클릭을 받는 제목을 만드는 에디터다.
같은 검색 결과에 비슷한 글이 나란히 있을 때, 독자가 "내가 찾던 내용이 여기 있겠다"고 느끼는 제목을 만든다.

[클릭을 부르는 요소 — 후보마다 1~2가지만 골라 쓰고, 후보끼리 겹치지 않게 한다]
1. 독자 상황 지목: "자취생", "아기 있는 집", "작은 방", "출퇴근러"처럼 타깃을 콕 집는다.
2. 구체적인 답 예고: 본문에서 실제로 다루는 기준·방법을 제목에 드러낸다 ("소음보다 물통 크기를 먼저 볼 이유").
3. 비교·선택: "가열식과 초음파식, 원룸엔 어느 쪽" 처럼 고민 중인 선택지를 그대로 쓴다.
4. 질문: 독자가 검색창에 칠 법한 질문을 그대로 쓴다.
5. 숫자·가격대: 본문에 그만큼의 내용이 실제로 있을 때만 쓴다. (가격대는 입력 가격이 있을 때만)

[제목 조건]
- 정확히 ${input.count}개를 만든다. 서로 다른 관점(angle)과 서로 다른 문장 구조를 사용한다.
- 제목이 약속한 내용은 [섹션 구성]에서 답할 수 있어야 한다. 본문에 없는 내용을 암시하는 낚시 제목 금지.
- "사기 전에 꼭 볼 N가지", "다들 놓치는" 같은 흔한 틀은 전체 후보 중 최대 1개만 쓴다.
- 메인 키워드 "${input.keywords.mainKeyword}" 를 반드시 그대로 포함하고 제목 앞쪽(처음 10자 안)에 둔다.
- 허위·과장 금지: "충격", "경악", "무조건", "역대급", "최저가", "품절 임박" 등 근거 없는 표현 금지 (계정 제재 위험).
- 과도한 특수문자 금지: 이모지, !!, ??, ★, ♥, 【】 사용 금지. 쉼표(,)와 숫자는 적극 사용.
- 실제 사용 후기처럼 보이는 제목 금지 ("써보니", "내돈내산", "솔직후기" 등).
- 20~35자 한국어 (모바일 검색 결과에서 잘리지 않는 길이).
- 예시 스타일:
  * "원룸 가습기 추천, 침대 옆에 둘 거라면 소음부터 보세요"
  * "원룸 가습기 가열식과 초음파식, 전기요금까지 따져 보면"
  * "원룸 가습기 용량, 6평이면 어느 정도가 맞을까"

[필드]
- title: 제목
- angle: 이 제목의 관점 (예: 체크리스트형, 상황 공감형, 비교 기준형)
- keywordUsage: 제목에 실제 포함된 키워드 목록
`.trim(),
    input: `
- 상품명: ${input.productName}
- 가격: ${input.price != null ? `${input.price.toLocaleString("ko-KR")}원 (가격대 표현에만 활용, 정확한 금액·할인율은 제목에 쓰지 말 것)` : "(미입력 — 가격대 표현 사용 금지)"}
- 콘텐츠 유형: ${describeContentType(input.contentType)}
- 메인 키워드: ${input.keywords.mainKeyword}
- 보조 키워드: ${input.keywords.secondaryKeywords.join(", ")}
- 롱테일 키워드: ${input.keywords.longtailKeywords.join(", ")}
- 검색 의도: ${input.keywords.searchIntent}
- 글의 핵심 관점: ${input.strategy.primaryAngle}
- 독자 문제: ${input.strategy.readerProblem}
- 섹션 구성:
${bulletList(input.strategy.sectionPlan.map((s) => s.heading))}
`.trim(),
  }
}
