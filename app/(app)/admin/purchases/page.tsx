import type { Metadata } from "next"
import Link from "next/link"
import { PurchaseReview } from "@/components/admin/purchase-review"
import { PageHeader } from "@/components/layout/page-header"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { requireAdmin } from "@/lib/admin/auth"
import { getDepositAccount } from "@/lib/credits/deposit"
import { PURCHASE_STATUS_LABELS, formatKrw, type PurchaseStatus } from "@/lib/credits/plans"
import { formatDateTime } from "@/lib/format-date"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "입금 확인" }

interface AdminPurchaseRow {
  id: string
  user_id: string
  email: string
  product_label: string
  credits: number
  amount_krw: number
  depositor_name: string
  status: PurchaseStatus
  admin_note: string | null
  admin_email: string | null
  processed_at: string | null
  created_at: string
}

const FILTERS: { value: PurchaseStatus | "all"; label: string }[] = [
  { value: "pending", label: "대기" },
  { value: "completed", label: "완료" },
  { value: "rejected", label: "반려" },
  { value: "canceled", label: "취소" },
  { value: "all", label: "전체" },
]

export default async function AdminPurchasesPage({ searchParams }: PageProps<"/admin/purchases">) {
  const { admin } = await requireAdmin()
  const params = await searchParams
  const status = FILTERS.find((f) => f.value === params.status)?.value ?? "pending"

  const { data, error } = await admin.rpc("admin_purchase_requests", { p_status: status === "all" ? null : status })
  const rows = (data ?? []) as AdminPurchaseRow[]
  const account = getDepositAccount()

  return (
    <>
      <PageHeader
        title="입금 확인"
        description={
          account
            ? `${account.bankName} ${account.accountNumber} 입금 내역과 신청서의 입금자명·금액을 대조한 뒤 처리하세요.`
            : "DEPOSIT_BANK_NAME, DEPOSIT_ACCOUNT_NUMBER 환경 변수가 없어 사용자에게 계좌가 안내되지 않습니다."
        }
      />

      {error && (
        <p className="mb-6 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          불러오기 실패: {error.message} (구매 신청 마이그레이션이 적용됐는지 확인하세요)
        </p>
      )}

      <div className="mb-4 flex gap-1">
        {FILTERS.map((f) => (
          <Link
            key={f.value}
            href={`/admin/purchases?status=${f.value}`}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm",
              f.value === status ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted",
            )}
          >
            {f.label}
          </Link>
        ))}
      </div>

      <Card>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>신청일</TableHead>
                <TableHead>사용자</TableHead>
                <TableHead>상품</TableHead>
                <TableHead className="text-right">금액</TableHead>
                <TableHead>입금자명</TableHead>
                <TableHead>상태 / 처리</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    신청이 없습니다.
                  </TableCell>
                </TableRow>
              )}
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-muted-foreground">{formatDateTime(r.created_at)}</TableCell>
                  <TableCell>
                    <Link href={`/admin/credits?user=${r.user_id}`} className="hover:underline">
                      {r.email}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {r.product_label}
                    <span className="text-muted-foreground"> · {r.credits.toLocaleString()}</span>
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{formatKrw(r.amount_krw)}</TableCell>
                  <TableCell className="font-medium">{r.depositor_name}</TableCell>
                  <TableCell>
                    {r.status === "pending" ? (
                      <PurchaseReview
                        requestId={r.id}
                        summary={`${r.depositor_name} · ${formatKrw(r.amount_krw)} · ${r.product_label}`}
                      />
                    ) : (
                      <div className="space-y-0.5 text-xs">
                        <Badge variant={r.status === "completed" ? "default" : "outline"}>
                          {PURCHASE_STATUS_LABELS[r.status]}
                        </Badge>
                        {r.processed_at && (
                          <p className="text-muted-foreground">
                            {formatDateTime(r.processed_at)}
                            {r.admin_email && ` · ${r.admin_email}`}
                          </p>
                        )}
                        {r.admin_note && <p className="text-muted-foreground">{r.admin_note}</p>}
                      </div>
                    )}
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
