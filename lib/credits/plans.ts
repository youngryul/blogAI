/**
 * 요금제·크레딧 단가 정의 (서버·클라이언트 공용).
 * 월 지급량은 DB 함수 plan_monthly_credits 와 맞춰야 한다.
 */
export type CreditPlan = "free" | "starter" | "pro" | "business"

export const PLANS: Record<CreditPlan, { label: string; monthlyCredits: number; priceKrw: number }> = {
  free: { label: "무료", monthlyCredits: 30, priceKrw: 0 },
  starter: { label: "스타터", monthlyCredits: 150, priceKrw: 14_900 },
  pro: { label: "프로", monthlyCredits: 400, priceKrw: 29_900 },
  business: { label: "비즈니스", monthlyCredits: 1_000, priceKrw: 69_900 },
}

/** 작업별 차감 크레딧. 원가(이미지 > 텍스트)에 비례하게 잡았다. */
export const CREDIT_COSTS = {
  /** 블로그 한 편 전체 파이프라인 (콘텐츠당 1회, 단계 재실행은 무료) */
  content: 10,
  /** 섹션 본문 AI 재생성 */
  section_regenerate: 1,
  /** 이미지 1장 재생성 */
  image_regenerate: 1,
  /** 에디터에서 재검수 */
  review: 1,
  /** 클립(숏폼) 대본 생성 */
  reel_script: 2,
} as const

export type CreditReason = keyof typeof CREDIT_COSTS

export const CREDIT_REASON_LABELS: Record<string, string> = {
  monthly_grant: "월 지급",
  content: "블로그 생성",
  section_regenerate: "섹션 재생성",
  image_regenerate: "이미지 재생성",
  review: "재검수",
  reel_script: "클립 대본",
  refund: "실패 환불",
  plan_change: "요금제 변경",
  purchase: "충전",
  adjust: "조정",
}

export interface CreditSummary {
  plan: CreditPlan
  balance: number
  monthly: number
}
