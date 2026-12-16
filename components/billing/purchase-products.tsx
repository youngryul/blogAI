"use client"

import { useActionState, useEffect, useState, useTransition } from "react"
import { Check, Copy, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { cancelPurchase, requestPurchase, type PurchaseActionState } from "@/app/(app)/billing/actions"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PRODUCTS, formatKrw, type CreditPlan, type CreditProduct } from "@/lib/credits/plans"
import { cn } from "@/lib/utils"

export interface DepositAccountView {
  bankName: string
  accountNumber: string
  accountHolder: string
}

/** 요금제·충전 상품 목록 + 무통장 입금 신청 다이얼로그 */
export function PurchaseProducts({
  account,
  currentPlan,
}: {
  account: DepositAccountView | null
  currentPlan: CreditPlan | null
}) {
  const [selected, setSelected] = useState<CreditProduct | null>(null)
  const plans = PRODUCTS.filter((p) => p.type === "plan")
  const packs = PRODUCTS.filter((p) => p.type === "credits")

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h2 className="font-semibold">요금제 (1개월 이용권)</h2>
          <p className="text-sm text-muted-foreground">
            결제하면 크레딧이 바로 더해지고, 1개월 동안 해당 요금제가 적용돼요. 같은 요금제를 다시 결제하면 기간이 이어서
            연장됩니다.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((p) => (
            <ProductCard
              key={p.key}
              product={p}
              highlight={p.key === "plan_pro"}
              current={currentPlan === p.key.replace("plan_", "")}
              onSelect={() => setSelected(p)}
            />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="font-semibold">크레딧 충전</h2>
          <p className="text-sm text-muted-foreground">요금제와 관계없이 필요한 만큼만 충전해요. 충전한 크레딧은 사라지지 않아요.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {packs.map((p) => (
            <ProductCard key={p.key} product={p} onSelect={() => setSelected(p)} />
          ))}
        </div>
      </section>

      {/* 상품이 바뀌면 다시 마운트해 이전 신청의 오류 메시지를 지운다 */}
      <DepositDialog key={selected?.key ?? "closed"} product={selected} account={account} onClose={() => setSelected(null)} />
    </div>
  )
}

function ProductCard({
  product,
  highlight,
  current,
  onSelect,
}: {
  product: CreditProduct
  highlight?: boolean
  current?: boolean
  onSelect: () => void
}) {
  return (
    <Card className={cn(highlight && "border-primary ring-1 ring-primary/30")}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {product.label}
          {current && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">이용 중</span>}
        </CardTitle>
        <CardDescription>{product.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-2xl font-semibold tabular-nums">{formatKrw(product.amountKrw)}</p>
        <p className="text-sm text-muted-foreground">{product.credits.toLocaleString()} 크레딧</p>
        <Button className="w-full" variant={highlight ? "default" : "outline"} onClick={onSelect}>
          {current ? "기간 연장" : "구매하기"}
        </Button>
      </CardContent>
    </Card>
  )
}

const INITIAL: PurchaseActionState = { ok: true, message: null }

function DepositDialog({
  product,
  account,
  onClose,
}: {
  product: CreditProduct | null
  account: DepositAccountView | null
  onClose: () => void
}) {
  const [state, action, pending] = useActionState(requestPurchase, INITIAL)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (state.ok && state.message) {
      toast.success(state.message)
      onClose()
    }
    // 성공 응답이 올 때만 닫는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  async function copyAccount() {
    if (!account) return
    await navigator.clipboard.writeText(account.accountNumber)
    setCopied(true)
    toast.success("계좌번호를 복사했어요.")
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Dialog open={Boolean(product)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{product?.label} 구매</DialogTitle>
          <DialogDescription>
            계좌로 입금한 뒤 입금자명을 적어 신청해 주세요. 관리자가 입금을 확인하면 크레딧이 지급돼요.
          </DialogDescription>
        </DialogHeader>

        {!account ? (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            입금 계좌가 아직 설정되지 않았어요. 잠시 후 다시 시도해 주세요.
          </p>
        ) : (
          product && (
            <form action={action} className="space-y-5">
              <input type="hidden" name="productKey" value={product.key} />

              <section className="space-y-2 rounded-lg border bg-muted/40 p-4">
                <p className="text-xs font-medium text-muted-foreground">1. 아래 계좌로 입금해 주세요</p>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">
                      {account.bankName}
                      {account.accountHolder && ` · 예금주 ${account.accountHolder}`}
                    </p>
                    <p className="font-mono text-lg font-semibold tracking-wide">{account.accountNumber}</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={copyAccount}>
                    {copied ? <Check /> : <Copy />}
                    복사
                  </Button>
                </div>
                <p className="text-sm">
                  입금액 <strong className="text-base tabular-nums">{formatKrw(product.amountKrw)}</strong>
                  <span className="text-muted-foreground"> · {product.credits.toLocaleString()} 크레딧</span>
                </p>
              </section>

              <section className="space-y-2">
                <Label htmlFor="depositorName">2. 입금자명</Label>
                <Input id="depositorName" name="depositorName" maxLength={30} placeholder="통장에 표시되는 이름" required />
                <p className="text-xs text-muted-foreground">입금자명과 금액이 일치해야 빠르게 확인돼요.</p>
              </section>

              {!state.ok && state.message && <p className="text-sm text-red-600">{state.message}</p>}

              <Button type="submit" className="w-full" disabled={pending}>
                {pending && <Loader2 className="animate-spin" />}
                입금했어요, 신청하기
              </Button>
            </form>
          )
        )}
      </DialogContent>
    </Dialog>
  )
}

/** 대기 중 신청 취소 버튼 */
export function CancelPurchaseButton({ requestId }: { requestId: string }) {
  const [pending, startTransition] = useTransition()
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await cancelPurchase(requestId)
          if (result.ok) toast.success(result.message)
          else toast.error(result.message)
        })
      }
    >
      {pending && <Loader2 className="animate-spin" />}
      취소
    </Button>
  )
}
