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
  /** 유료 요금제 만료 시각. 무료면 null */
  planExpiresAt?: string | null
  /** 관리자 계정: 차감하지 않으므로 잔액 대신 무제한으로 표시한다 */
  unlimited: boolean
}

/**
 * 무통장 입금 판매 상품. 금액·지급량의 기준은 DB 함수 credit_product 이고, 여기는 화면 표시용이다.
 * 키 규칙: plan_<요금제>, credits_<수량>
 */
export interface CreditProduct {
  key: string
  type: "plan" | "credits"
  label: string
  credits: number
  amountKrw: number
  description: string
}

export const PRODUCTS: CreditProduct[] = [
  { key: "plan_starter", type: "plan", label: "스타터 1개월", credits: 150, amountKrw: 14_900, description: "블로그 약 15편" },
  { key: "plan_pro", type: "plan", label: "프로 1개월", credits: 400, amountKrw: 29_900, description: "블로그 약 40편" },
  { key: "plan_business", type: "plan", label: "비즈니스 1개월", credits: 1_000, amountKrw: 69_900, description: "블로그 약 100편" },
  { key: "credits_50", type: "credits", label: "크레딧 50", credits: 50, amountKrw: 5_000, description: "블로그 약 5편" },
  { key: "credits_120", type: "credits", label: "크레딧 120", credits: 120, amountKrw: 11_000, description: "블로그 약 12편 · 8% 할인" },
  { key: "credits_300", type: "credits", label: "크레딧 300", credits: 300, amountKrw: 25_000, description: "블로그 약 30편 · 17% 할인" },
]

export type PurchaseStatus = "pending" | "completed" | "rejected" | "canceled"

export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  pending: "입금 확인 중",
  completed: "지급 완료",
  rejected: "반려",
  canceled: "취소",
}

export function formatKrw(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`
}
