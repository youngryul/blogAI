import { MAX_COMPARED_KEYWORDS, type KeywordProvider, type KeywordScore } from "@/lib/keywords/provider"

/** keyword_analyses.metrics 컬럼 구조 */
export interface KeywordMetrics {
  source: string
  comparison: KeywordScore[]
  /**
   * switched: 더 많이 찾는 대안으로 변경 / kept: AI 추천 유지 / fixed: 사용자 지정 유지
   * no_data: 모두 검색이 적어 비교 불가 / unavailable: 연동 안 됨 또는 조회 실패
   */
  selection: "switched" | "kept" | "fixed" | "no_data" | "unavailable"
  note: string
}

/** 근소한 차이로 AI 추천을 뒤집지 않도록, 이 배수 이상 더 검색될 때만 바꾼다. */
const SWITCH_MARGIN = 1.2

const sameKey = (keyword: string) => keyword.replace(/\s+/g, "").toLowerCase()

/** 메인 키워드를 맨 앞에 두고 중복과 너무 넓은 한 단어 대안을 뺀 비교 후보 */
export function buildCandidates(mainKeyword: string, alternatives: string[]): string[] {
  const seen = new Set([sameKey(mainKeyword)])
  const candidates = [mainKeyword]
  for (const raw of alternatives) {
    const keyword = raw.trim().replace(/\s+/g, " ")
    if (!keyword.includes(" ") || seen.has(sameKey(keyword))) continue
    seen.add(sameKey(keyword))
    candidates.push(keyword)
  }
  return candidates.slice(0, MAX_COMPARED_KEYWORDS)
}

/**
 * 후보의 상대 검색 비율을 비교해 메인 키워드를 정한다.
 * 조회에 실패해도 글 생성은 멈추지 않고 AI 추천으로 진행한다.
 */
export async function selectMainKeyword(
  provider: KeywordProvider,
  input: { mainKeyword: string; alternatives: string[]; fixed: boolean },
): Promise<{ mainKeyword: string; metrics: KeywordMetrics }> {
  const { mainKeyword, fixed } = input
  const keep = (selection: KeywordMetrics["selection"], note: string, comparison: KeywordScore[] = []) => ({
    mainKeyword,
    metrics: { source: provider.name, comparison, selection, note },
  })

  let scores: KeywordScore[] | null
  try {
    scores = await provider.compare(buildCandidates(mainKeyword, input.alternatives))
  } catch (error) {
    console.error("[keywords] 검색 비율 비교 실패", error)
    return keep("unavailable", "네이버 검색 비율을 불러오지 못해 비교 없이 진행했습니다.")
  }
  if (!scores) return keep("unavailable", "AI가 추천한 키워드입니다. 네이버 검색 비율 비교는 연동되어 있지 않습니다.")

  const comparison = [...scores].sort((a, b) => b.score - a.score)
  const best = comparison[0]
  if (!best || best.score <= 0) {
    return keep("no_data", "후보 모두 검색이 적어 네이버 데이터랩에서 비교할 수 없었습니다.")
  }
  if (fixed) return keep("fixed", "직접 지정한 키워드를 그대로 사용했습니다. 비교 결과는 참고용입니다.", comparison)

  const current = comparison.find((item) => item.keyword === mainKeyword)?.score ?? 0
  if (best.keyword === mainKeyword || best.score < current * SWITCH_MARGIN) {
    return keep("kept", "AI가 추천한 키워드를 유지했습니다. 더 뚜렷하게 많이 찾는 후보가 없습니다.", comparison)
  }
  return {
    mainKeyword: best.keyword,
    metrics: {
      source: provider.name,
      comparison,
      selection: "switched",
      note: `AI 추천 "${mainKeyword}" 대신 더 많이 찾는 키워드로 바꿨습니다.`,
    },
  }
}

/** 메인 키워드가 바뀌면 원래 키워드는 보조 키워드로 남기고, 새 메인과 겹치는 항목은 뺀다. */
export function applyMainKeyword<
  T extends { mainKeyword: string; secondaryKeywords: string[]; longtailKeywords: string[] },
>(analysis: T, mainKeyword: string): T {
  if (analysis.mainKeyword === mainKeyword) return analysis
  const differs = (keyword: string) => sameKey(keyword) !== sameKey(mainKeyword)
  const previous = sameKey(analysis.mainKeyword)
  return {
    ...analysis,
    mainKeyword,
    secondaryKeywords: [
      analysis.mainKeyword,
      ...analysis.secondaryKeywords.filter((keyword) => differs(keyword) && sameKey(keyword) !== previous),
    ],
    longtailKeywords: analysis.longtailKeywords.filter(differs),
  }
}
