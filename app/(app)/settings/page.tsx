import type { Metadata } from "next"
import Link from "next/link"
import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { ExtensionTokenForm } from "@/components/blog/extension-token-form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PageHeader } from "@/components/layout/page-header"
import { BlogLinkForm } from "@/components/blog/blog-link-form"
import { DEFAULT_DISCLOSURE } from "@/lib/constants"
import { isAdminUser } from "@/lib/admin/auth"
import { CREDIT_COSTS, CREDIT_REASON_LABELS, PLANS } from "@/lib/credits/plans"
import { getCreditSummary } from "@/lib/credits/server"
import { formatDateTime } from "@/lib/format-date"
import { aiConfig, isAIMockMode } from "@/lib/env"
import { getLinkedBlogId } from "@/lib/naver/blog"
import { createClient } from "@/lib/supabase/server"
import type { AIUsageRow, ProfileRow } from "@/types"

export const metadata: Metadata = { title: "설정" }

async function updateProfile(formData: FormData) {
  "use server"
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user) return
  const displayName = String(formData.get("displayName") ?? "").trim().slice(0, 50)
  // profiles 는 다른 서비스와 공유 중(nickname 필수)이라 새 행을 만들지 않고, 있는 행만 수정
  await supabase.from("profiles").update({ display_name: displayName || null }).eq("id", data.user.id)
  revalidatePath("/settings")
}

export default async function SettingsPage() {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  const monthStart = new Date()
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)

  const requestHeaders = await headers()
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000"
  const proto = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")
  const appUrl = `${proto}://${host}`

  // 잔액 조회가 이번 달 지급을 먼저 처리하므로 원장 조회보다 앞서 실행한다
  const credits = await getCreditSummary(supabase, await isAdminUser(supabase, userData.user?.id))
  const [{ data: profile }, { data: usage }, linkedBlogId, { data: extToken }, { data: ledger }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userData.user?.id ?? "").maybeSingle(),
    supabase
      .from("ai_usage")
      .select("action, model, input_tokens, output_tokens, image_count, estimated_cost")
      .gte("created_at", monthStart.toISOString()),
    getLinkedBlogId(supabase, userData.user?.id),
    supabase.from("extension_tokens").select("last_used_at").maybeSingle(),
    supabase
      .from("credit_ledger")
      .select("id, delta, reason, created_at")
      .neq("delta", 0)
      .order("created_at", { ascending: false })
      .limit(10),
  ])
  const extension = extToken as { last_used_at: string | null } | null

  const rows = (usage ?? []) as Pick<
    AIUsageRow,
    "action" | "model" | "input_tokens" | "output_tokens" | "image_count" | "estimated_cost"
  >[]
  const totals = rows.reduce(
    (acc, r) => ({
      calls: acc.calls + 1,
      input: acc.input + r.input_tokens,
      output: acc.output + r.output_tokens,
      images: acc.images + r.image_count,
      cost: acc.cost + Number(r.estimated_cost),
    }),
    { calls: 0, input: 0, output: 0, images: 0, cost: 0 },
  )
  const mock = isAIMockMode()
  const p = profile as ProfileRow | null

  return (
    <>
      <PageHeader title="설정" description="계정과 AI 사용 현황을 확인합니다." />
      <div className="grid gap-6 lg:grid-cols-2">
        {credits && (
          <Card id="credits" className="scroll-mt-20 lg:col-span-2">
            <CardHeader>
              <CardTitle>크레딧</CardTitle>
              <CardDescription>
                {PLANS[credits.plan]?.label ?? credits.plan} 플랜 ·{" "}
                {credits.planExpiresAt
                  ? `${formatDateTime(credits.planExpiresAt)}까지 이용 · 구매한 크레딧은 이월됩니다.`
                  : `매달 1일(한국 시간) ${PLANS.free.monthlyCredits} 크레딧까지 채워집니다.`}{" "}
                <Link href="/billing" className="underline">
                  충전하기
                </Link>
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6 text-sm md:grid-cols-3">
              <div className="space-y-1">
                <p className="text-muted-foreground">보유 크레딧</p>
                <p className="text-3xl font-semibold tabular-nums">{credits.unlimited ? "무제한" : credits.balance.toLocaleString()}</p>
                <p className="text-xs text-muted-foreground">
                  {credits.unlimited
                    ? "관리자 계정은 크레딧이 차감되지 않습니다."
                    : `블로그 약 ${Math.floor(credits.balance / CREDIT_COSTS.content).toLocaleString()}편 분량`}
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-muted-foreground">차감 기준</p>
                <Row label="블로그 한 편 (단계 재실행 무료)">{CREDIT_COSTS.content}</Row>
                <Row label="섹션 재생성">{CREDIT_COSTS.section_regenerate}</Row>
                <Row label="이미지 재생성 (장당)">{CREDIT_COSTS.image_regenerate}</Row>
                <Row label="에디터 재검수">{CREDIT_COSTS.review}</Row>
                <Row label="클립 대본">{CREDIT_COSTS.reel_script}</Row>
                <p className="text-xs text-muted-foreground">AI 작업이 실패하면 차감한 크레딧을 돌려드립니다.</p>
              </div>
              <div className="space-y-2">
                <p className="text-muted-foreground">최근 내역</p>
                {(ledger ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground">아직 내역이 없습니다.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {(ledger as { id: string; delta: number; reason: string; created_at: string }[]).map((entry) => (
                      <li key={entry.id} className="flex items-center gap-2 text-xs">
                        <span className="text-muted-foreground tabular-nums">{formatDateTime(entry.created_at)}</span>
                        <span>{CREDIT_REASON_LABELS[entry.reason] ?? entry.reason}</span>
                        <span
                          className={`ml-auto font-medium tabular-nums ${entry.delta > 0 ? "text-emerald-600" : ""}`}
                        >
                          {entry.delta > 0 ? `+${entry.delta}` : entry.delta}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>프로필</CardTitle>
            <CardDescription>{userData.user?.email}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={updateProfile} className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="displayName">표시 이름</Label>
                <Input id="displayName" name="displayName" defaultValue={p?.display_name ?? ""} />
              </div>
              <Button type="submit">저장</Button>
            </form>
          </CardContent>
        </Card>

        <Card id="blog" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>네이버 블로그 연결</CardTitle>
            <CardDescription>Dashboard에 방문자 수와 최근 게시물 수를 표시합니다.</CardDescription>
          </CardHeader>
          <CardContent>
            <BlogLinkForm currentBlogId={linkedBlogId} />
          </CardContent>
        </Card>

        <Card id="extension" className="scroll-mt-20">
          <CardHeader>
            <CardTitle>크롬 확장 프로그램 연결</CardTitle>
            <CardDescription>
              로그인된 네이버 화면에서 방문자 수·애드포스트·브랜드 커넥트 수익을 가져옵니다. 설치 방법은 extension/README.md 참고.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ExtensionTokenForm connected={Boolean(extension)} lastUsedAt={extension?.last_used_at ?? null} appUrl={appUrl} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>AI 설정</CardTitle>
            <CardDescription>환경 변수로 설정합니다. (README 참고)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Row label="모드">
              {mock ? <Badge variant="outline">Mock Mode</Badge> : <Badge>OpenAI 연결됨</Badge>}
            </Row>
            <Row label="텍스트 모델">{aiConfig.textModel}</Row>
            <Row label="이미지 모델">
              {aiConfig.imageModel} ({aiConfig.imageQuality})
            </Row>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>이번 달 AI 사용량</CardTitle>
            <CardDescription>예상 비용은 추정치이며 실제 청구 금액과 다를 수 있습니다.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4 text-sm">
            <UsageStat label="AI 호출" value={`${totals.calls.toLocaleString()}회`} />
            <UsageStat label="이미지 생성" value={`${totals.images.toLocaleString()}장`} />
            <UsageStat label="입력 토큰" value={totals.input.toLocaleString()} />
            <UsageStat label="출력 토큰" value={totals.output.toLocaleString()} />
            <UsageStat label="예상 비용" value={`$${totals.cost.toFixed(3)}`} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>콘텐츠 작성 원칙</CardTitle>
            <CardDescription>모든 AI 생성에 적용됩니다.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>· 입력한 상품 정보만 사실로 사용하며, 확인되지 않은 기능·효과를 만들지 않습니다.</p>
            <p>· 실제 사용하지 않은 제품을 사용한 것처럼 쓰지 않습니다.</p>
            <p>· 쇼핑 커넥트 링크는 기본 최대 2회만 배치합니다.</p>
            <p>· 네이버 블로그 자동 로그인·자동 발행 기능은 제공하지 않습니다. 복사 후 직접 게시하세요.</p>
            <p className="rounded-md bg-muted p-2 text-xs">기본 광고 표시 문구: {DEFAULT_DISCLOSURE}</p>
          </CardContent>
        </Card>
      </div>
    </>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{children}</span>
    </div>
  )
}

function UsageStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
    </div>
  )
}
