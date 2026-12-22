/**
 * 키워드 데이터 Provider 추상화.
 *
 * - AIKeywordProvider: 외부 데이터 없이 AI 추천을 그대로 쓴다. (키가 없을 때 기본)
 * - DataLabKeywordProvider: 네이버 데이터랩 검색어 트렌드로 후보끼리의 상대적인 검색 비율을 비교한다.
 *
 * 네이버 검색광고 API(키워드 도구)와 블로그 검색 API 는 쓰지 않는다. 두 API 의 약관이 광고 관리·검색결과 제공
 * 목적 밖의 사용을 금지해, 블로그 키워드 선정에 쓰면 위반이 된다.
 */
export type KeywordTrend = "rising" | "stable" | "falling"

export interface KeywordScore {
  keyword: string
  /** 비교한 후보 중 가장 많이 검색된 키워드를 100 으로 둔 상대값. 실제 검색 횟수가 아니다. */
  score: number
  /** 최근 3개월과 그 직전 3개월의 비교. 직전 데이터가 없으면 null */
  trend: KeywordTrend | null
}

export interface KeywordProvider {
  readonly name: string
  /** 후보의 상대 검색 비율을 비교한다. 비교 데이터를 제공하지 않으면 null */
  compare(keywords: string[]): Promise<KeywordScore[] | null>
}

export class AIKeywordProvider implements KeywordProvider {
  readonly name = "ai"

  async compare(): Promise<null> {
    return null
  }
}

/** 데이터랩이 한 요청에서 비교할 수 있는 최대 후보 수. 요청이 다르면 기준값이 달라 서로 비교할 수 없다. */
export const MAX_COMPARED_KEYWORDS = 5

const DATALAB_URL = "https://naverapihub.apigw.ntruss.com/search-trend/v1/search"
const REQUEST_TIMEOUT_MS = 5_000
/** 최근 구간과 직전 구간의 길이(개월) */
const WINDOW_MONTHS = 3
/** 이 비율 이상 변해야 상승·하락으로 본다. */
const TREND_THRESHOLD = 0.2

interface DataLabResponse {
  results?: { title?: string; data?: { period?: string; ratio?: number }[] }[]
}

/** 네이버 클라우드 NAVER API HUB 의 검색어 트렌드 API */
export class DataLabKeywordProvider implements KeywordProvider {
  readonly name = "naver_datalab"

  constructor(private readonly config: { clientId: string; clientSecret: string }) {}

  async compare(keywords: string[]): Promise<KeywordScore[]> {
    const months = recentMonths(new Date(), WINDOW_MONTHS * 2)
    const response = await fetch(DATALAB_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-NCP-APIGW-API-KEY-ID": this.config.clientId,
        "X-NCP-APIGW-API-KEY": this.config.clientSecret,
      },
      body: JSON.stringify({
        startDate: months[0],
        endDate: lastDayOfMonth(months[months.length - 1]),
        timeUnit: "month",
        keywordGroups: keywords
          .slice(0, MAX_COMPARED_KEYWORDS)
          .map((keyword) => ({ groupName: keyword, keywords: [keyword] })),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 300)
      throw new Error(`데이터랩 검색어 트렌드 조회 실패 (${response.status}): ${detail}`)
    }
    return toKeywordScores((await response.json()) as DataLabResponse, months)
  }
}

/** 완전히 끝난 최근 n개월의 1일 목록 (한국 시간, 오래된 순). 이번 달은 집계 중이라 제외한다. */
function recentMonths(now: Date, count: number): string[] {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() - count + i, 1)).toISOString().slice(0, 10),
  )
}

function lastDayOfMonth(firstDay: string): string {
  const [year, month] = firstDay.split("-").map(Number)
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
}

/** 검색이 거의 없는 달은 응답에서 빠지므로 0 으로 채워 평균을 낸다. */
export function toKeywordScores(response: DataLabResponse, months: string[]): KeywordScore[] {
  const rows = (response.results ?? []).map((result) => {
    const byPeriod = new Map((result.data ?? []).map((point) => [point.period, point.ratio ?? 0]))
    const ratios = months.map((month) => byPeriod.get(month) ?? 0)
    return {
      keyword: result.title ?? "",
      previous: average(ratios.slice(0, WINDOW_MONTHS)),
      recent: average(ratios.slice(-WINDOW_MONTHS)),
    }
  })
  const top = Math.max(0, ...rows.map((row) => row.recent))
  return rows.map(({ keyword, previous, recent }) => ({
    keyword,
    score: top > 0 ? Math.round((recent / top) * 1000) / 10 : 0,
    trend: previous > 0 ? toTrend(recent / previous - 1) : null,
  }))
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function toTrend(change: number): KeywordTrend {
  if (change >= TREND_THRESHOLD) return "rising"
  if (change <= -TREND_THRESHOLD) return "falling"
  return "stable"
}

export function getKeywordProvider(): KeywordProvider {
  const clientId = process.env.NAVER_API_HUB_CLIENT_ID?.trim()
  const clientSecret = process.env.NAVER_API_HUB_CLIENT_SECRET?.trim()
  return clientId && clientSecret ? new DataLabKeywordProvider({ clientId, clientSecret }) : new AIKeywordProvider()
}
