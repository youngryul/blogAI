"use client"

import { useActionState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { adjustCredits, changePlan, type AdminActionState } from "@/app/(app)/admin/credits/actions"
import { PLANS, type CreditPlan } from "@/lib/credits/plans"
import { cn } from "@/lib/utils"

const INITIAL: AdminActionState = { ok: true, message: null }

function Message({ state }: { state: AdminActionState }) {
  if (!state.message) return null
  return <p className={cn("text-sm", state.ok ? "text-primary" : "text-red-600")}>{state.message}</p>
}

/** 크레딧 수동 지급/회수 */
export function AdjustCreditsForm({ userId }: { userId: string }) {
  const [state, action, pending] = useActionState(adjustCredits, INITIAL)

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="userId" value={userId} />
      <div className="grid grid-cols-[8rem_1fr] gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="delta">크레딧</Label>
          <Input id="delta" name="delta" type="number" step={1} placeholder="예: 50 또는 -10" required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="memo">사유</Label>
          <Input id="memo" name="memo" maxLength={200} placeholder="예: 계좌이체 입금 확인, 오류 보상" required />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">양수는 지급, 음수는 회수입니다. 사유와 처리한 관리자가 내역에 남습니다.</p>
      <Message state={state} />
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        적용
      </Button>
    </form>
  )
}

/** 요금제 변경 */
export function ChangePlanForm({ userId, plan }: { userId: string; plan: CreditPlan }) {
  const [state, action, pending] = useActionState(changePlan, INITIAL)

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="userId" value={userId} />
      <div className="space-y-1.5">
        <Label htmlFor="plan">요금제</Label>
        <select
          id="plan"
          name="plan"
          defaultValue={plan}
          className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs"
        >
          {Object.entries(PLANS).map(([key, p]) => (
            <option key={key} value={key}>
              {p.label} · 월 {p.monthlyCredits.toLocaleString()} 크레딧 · ₩{p.priceKrw.toLocaleString()}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="topUp" defaultChecked className="size-4" />
        새 요금제 월 크레딧까지 바로 채우기
      </label>
      <Message state={state} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        요금제 변경
      </Button>
    </form>
  )
}
