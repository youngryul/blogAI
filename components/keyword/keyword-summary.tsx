import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { KeywordTrend } from "@/lib/keywords/provider"
import type { KeywordMetrics } from "@/lib/keywords/select"
import type { KeywordAnalysisRow, SearchIntentType } from "@/types"

const INTENT_LABELS: Record<SearchIntentType, string> = {
  informational: "정보 탐색",
  commercial: "구매 전 비교·검토",
  transactional: "구매 직전",
}

const TREND_LABELS: Record<KeywordTrend, string> = {
  rising: "증가",
  stable: "비슷",
  falling: "감소",
}

export function KeywordSummary({ keyword, compact = false }: { keyword: KeywordAnalysisRow; compact?: boolean }) {
  // 비교 기능 이전에 저장된 분석에는 comparison 이 없다.
  const metrics = keyword.metrics as Partial<KeywordMetrics> | null
  const comparison = metrics?.comparison ?? []
  return (
    <Card size={compact ? "sm" : "default"}>
      <CardHeader>
        <CardTitle>키워드 분석</CardTitle>
        <CardDescription>{keyword.search_intent}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">메인</span>
          <Badge className="text-sm">{keyword.main_keyword}</Badge>
          {keyword.search_intent_type && <Badge variant="outline">{INTENT_LABELS[keyword.search_intent_type]}</Badge>}
        </div>
        {comparison.length > 0 && <KeywordComparison items={comparison} mainKeyword={keyword.main_keyword} />}
        <KeywordGroup title="보조 키워드" items={keyword.secondary_keywords} />
        <KeywordGroup title="롱테일 키워드" items={keyword.longtail_keywords} />
        {!compact && (
          <div>
            <p className="mb-1.5 font-medium">검색 사용자 질문</p>
            <ul className="space-y-1 text-muted-foreground">
              {keyword.user_questions.map((q) => (
                <li key={q}>· {q}</li>
              ))}
            </ul>
          </div>
        )}
        {metrics?.note && <p className="text-xs text-muted-foreground">{metrics.note}</p>}
      </CardContent>
    </Card>
  )
}

function KeywordComparison({ items, mainKeyword }: { items: KeywordMetrics["comparison"]; mainKeyword: string }) {
  return (
    <div>
      <p className="mb-1.5 font-medium">네이버 검색 비율 비교</p>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.keyword}>
            <div className="flex items-baseline justify-between gap-3">
              <span className={item.keyword === mainKeyword ? "font-medium" : "text-muted-foreground"}>
                {item.keyword}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {item.score > 0 ? item.score : "데이터 부족"}
                {item.score > 0 && item.trend && ` · ${TREND_LABELS[item.trend]}`}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full rounded-full bg-primary" style={{ width: `${item.score}%` }} />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-xs text-muted-foreground">
        최근 3개월 기준, 1위를 100으로 둔 상대값입니다(실제 검색 횟수 아님). 증감은 직전 3개월과 비교했습니다. 출처: 네이버
        데이터랩
      </p>
    </div>
  )
}

function KeywordGroup({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="mb-1.5 font-medium">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <Badge key={item} variant="secondary" className="font-normal">
            {item}
          </Badge>
        ))}
      </div>
    </div>
  )
}
