"use client"

import { useState, useTransition } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { completePurchase, rejectPurchase } from "@/app/(app)/admin/purchases/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

/** 대기 중 신청 처리: 메모 + 입금 확인(지급) / 반려 */
export function PurchaseReview({ requestId, summary }: { requestId: string; summary: string }) {
  const [note, setNote] = useState("")
  const [pending, startTransition] = useTransition()
  const [action, setAction] = useState<"complete" | "reject" | null>(null)

  function run(kind: "complete" | "reject") {
    if (kind === "reject" && !note.trim()) {
      toast.error("반려 사유를 입력하세요. 사용자에게 표시됩니다.")
      return
    }
    if (kind === "complete" && !window.confirm(`입금을 확인했나요?\n${summary}`)) return
    setAction(kind)
    startTransition(async () => {
      const result = kind === "complete" ? await completePurchase(requestId, note) : await rejectPurchase(requestId, note)
      if (result.ok) toast.success(result.message)
      else toast.error(result.message)
      setAction(null)
    })
  }

  return (
    <div className="flex min-w-72 items-center gap-2">
      <Input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={200}
        placeholder="메모 (반려 시 필수)"
        className="h-8"
      />
      <Button size="sm" disabled={pending} onClick={() => run("complete")}>
        {pending && action === "complete" && <Loader2 className="animate-spin" />}
        입금 확인
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run("reject")}>
        {pending && action === "reject" && <Loader2 className="animate-spin" />}
        반려
      </Button>
    </div>
  )
}
