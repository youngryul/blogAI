import type { Metadata } from "next"
import { CancelPurchaseButton, PurchaseProducts } from "@/components/billing/purchase-products"
import { PageHeader } from "@/components/layout/page-header"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { isAdminUser } from "@/lib/admin/auth"
import { getDepositAccount } from "@/lib/credits/deposit"
import { PLANS, PURCHASE_STATUS_LABELS, formatKrw, type PurchaseStatus } from "@/lib/credits/plans"
import { getCreditSummary } from "@/lib/credits/server"
import { formatDate, formatDateTime } from "@/lib/format-date"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "요금제·충전" }

interface PurchaseRow {
  id: string
  product_label: string
  amount_krw: number
  credits: number
  depositor_name: string
  status: PurchaseStatus
  admin_note: string | null
  created_at: string
}

const STATUS_VARIANT: Record<PurchaseStatus, "default" | "outline" | "secondary" | "destructive"> = {
  pending: "secondary",
  completed: "default",
  rejected: "destructive",
  canceled: "outline",
}

export default async function BillingPage() {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  const isAdmin = await isAdminUser(supabase, userData.user?.id)
  const [credits, { data }] = await Promise.all([
    getCreditSummary(supabase, isAdmin),
    supabase
      .from("credit_purchase_requests")
      .select("id, product_label, amount_krw, credits, depositor_name, status, admin_note, created_at")
      .order("created_at", { ascending: false })
      .limit(30),
  ])
  const requests = (data ?? []) as PurchaseRow[]

  return (
    <>
      <PageHeader title="요금제·충전" description="계좌이체로 요금제를 구매하거나 크레딧을 충전합니다." />

      {credits && (
        <Card className="mb-8">
          <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-2 py-5 text-sm">
            <div>
              <p className="text-muted-foreground">현재 요금제</p>
              <p className="text-lg font-semibold">
                {PLANS[credits.plan]?.label ?? credits.plan}
                {credits.planExpiresAt && (
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    {formatDate(credits.planExpiresAt)}까지
                  </span>
                )}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">보유 크레딧</p>
              <p className="text-lg font-semibold tabular-nums">{credits.unlimited ? "무제한" : credits.balance.toLocaleString()}</p>
            </div>
            <p className="text-xs text-muted-foreground">
              {credits.unlimited
                ? "관리자 계정은 크레딧이 차감되지 않아요."
                : `무료 요금제는 매달 1일 ${PLANS.free.monthlyCredits} 크레딧까지 채워져요.`}
            </p>
          </CardContent>
        </Card>
      )}

      <PurchaseProducts account={getDepositAccount()} currentPlan={credits?.plan ?? null} />

      <Card className="mt-10">
        <CardHeader>
          <CardTitle>신청 내역</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>신청일</TableHead>
                <TableHead>상품</TableHead>
                <TableHead className="text-right">금액</TableHead>
                <TableHead>입금자명</TableHead>
                <TableHead>상태</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    아직 신청 내역이 없어요.
                  </TableCell>
                </TableRow>
              )}
              {requests.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-muted-foreground">{formatDateTime(r.created_at)}</TableCell>
                  <TableCell>
                    {r.product_label}
                    <span className="text-muted-foreground"> · {r.credits.toLocaleString()} 크레딧</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatKrw(r.amount_krw)}</TableCell>
                  <TableCell>{r.depositor_name}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[r.status]}>{PURCHASE_STATUS_LABELS[r.status]}</Badge>
                    {r.admin_note && <p className="mt-1 text-xs text-muted-foreground">{r.admin_note}</p>}
                  </TableCell>
                  <TableCell className="text-right">
                    {r.status === "pending" && <CancelPurchaseButton requestId={r.id} />}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  )
}
