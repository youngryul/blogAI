import type { Metadata } from "next"
import Link from "next/link"
import { AdjustCreditsForm, ChangePlanForm } from "@/components/admin/credit-admin-forms"
import { PageHeader } from "@/components/layout/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { requireAdmin } from "@/lib/admin/auth"
import { CREDIT_REASON_LABELS, PLANS, type CreditPlan } from "@/lib/credits/plans"
import { formatDate, formatDateTime } from "@/lib/format-date"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "크레딧 관리" }

interface OverviewRow {
  user_id: string
  email: string
  plan: CreditPlan
  balance: number
  used_this_month: number
  joined_at: string
  last_activity_at: string | null
}

interface LedgerRow {
  id: string
  user_id: string
  email: string
  delta: number
  reason: string
  memo: string | null
  admin_email: string | null
  created_at: string
}

export default async function AdminCreditsPage({ searchParams }: PageProps<"/admin/credits">) {
  const { admin } = await requireAdmin()
  const params = await searchParams
  const q = typeof params.q === "string" ? params.q.trim() : ""
  const rawUser = typeof params.user === "string" ? params.user : null
  const selectedId = rawUser && /^[0-9a-f-]{36}$/i.test(rawUser) ? rawUser : null

  const [overview, ledger] = await Promise.all([
    admin.rpc("admin_credit_overview", { p_search: q || null }),
    admin.rpc("admin_credit_ledger", { p_user_id: selectedId, p_limit: selectedId ? 100 : 50 }),
  ])
  const users = (overview.data ?? []) as OverviewRow[]
  const entries = (ledger.data ?? []) as LedgerRow[]
  const loadError = overview.error?.message ?? ledger.error?.message
  const selected = selectedId ? users.find((u) => u.user_id === selectedId) : undefined

  const totals = users.reduce(
    (acc, u) => ({ balance: acc.balance + u.balance, used: acc.used + u.used_this_month }),
    { balance: 0, used: 0 },
  )
  const linkFor = (userId: string | null) => {
    const sp = new URLSearchParams()
    if (q) sp.set("q", q)
    if (userId) sp.set("user", userId)
    const s = sp.toString()
    return s ? `/admin/credits?${s}` : "/admin/credits"
  }

  return (
    <>
      <PageHeader
        title="크레딧 관리"
        description="사용자별 요금제와 크레딧을 확인하고 수동으로 지급·회수합니다. 모든 조정은 내역에 남습니다."
      />

      {loadError && (
        <p className="mb-6 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          불러오기 실패: {loadError} (크레딧 관리자 마이그레이션이 적용됐는지 확인하세요)
        </p>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="사용자" value={`${users.length.toLocaleString()}명`} />
        <Stat label="보유 크레딧 합계" value={totals.balance.toLocaleString()} />
        <Stat label="이번 달 사용 합계" value={totals.used.toLocaleString()} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <CardTitle>사용자</CardTitle>
            <form className="flex gap-2" action="/admin/credits">
              <Input name="q" defaultValue={q} placeholder="이메일 검색" className="w-56" />
              <Button type="submit" variant="outline">
                검색
              </Button>
            </form>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>이메일</TableHead>
                  <TableHead>요금제</TableHead>
                  <TableHead className="text-right">잔액</TableHead>
                  <TableHead className="text-right">이번 달 사용</TableHead>
                  <TableHead>최근 활동</TableHead>
                  <TableHead>가입</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      사용자가 없습니다.
                    </TableCell>
                  </TableRow>
                )}
                {users.map((u) => (
                  <TableRow key={u.user_id} className={cn(u.user_id === selectedId && "bg-primary/5")}>
                    <TableCell>
                      <Link href={linkFor(u.user_id)} className="font-medium hover:underline">
                        {u.email}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant={u.plan === "free" ? "outline" : "default"}>{PLANS[u.plan]?.label ?? u.plan}</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{u.balance.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{u.used_this_month.toLocaleString()}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {u.last_activity_at ? formatDateTime(u.last_activity_at) : "-"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{formatDate(u.joined_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="space-y-6">
          {selected ? (
            <Card>
              <CardHeader>
                <CardTitle className="truncate">{selected.email}</CardTitle>
                <CardDescription>
                  {PLANS[selected.plan]?.label ?? selected.plan} · 잔액 {selected.balance.toLocaleString()} 크레딧 ·{" "}
                  <Link href={linkFor(null)} className="underline">
                    선택 해제
                  </Link>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <AdjustCreditsForm key={`adjust-${selected.user_id}`} userId={selected.user_id} />
                <hr />
                <ChangePlanForm key={`plan-${selected.user_id}`} userId={selected.user_id} plan={selected.plan} />
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">
                사용자를 선택하면 크레딧 지급·회수와 요금제 변경을 할 수 있습니다.
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>{selected ? "이 사용자 내역" : "최근 전체 내역"}</CardTitle>
            </CardHeader>
            <CardContent>
              {entries.length === 0 ? (
                <p className="text-sm text-muted-foreground">내역이 없습니다.</p>
              ) : (
                <ul className="space-y-2.5">
                  {entries.map((e) => (
                    <li key={e.id} className="text-xs">
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground tabular-nums">{formatDateTime(e.created_at)}</span>
                        <span>{CREDIT_REASON_LABELS[e.reason] ?? e.reason}</span>
                        <span className={cn("ml-auto font-medium tabular-nums", e.delta > 0 && "text-emerald-600")}>
                          {e.delta > 0 ? `+${e.delta}` : e.delta}
                        </span>
                      </div>
                      {!selected && <p className="truncate text-muted-foreground">{e.email}</p>}
                      {e.memo && (
                        <p className="text-muted-foreground">
                          {e.memo}
                          {e.admin_email && ` · ${e.admin_email}`}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="py-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  )
}
