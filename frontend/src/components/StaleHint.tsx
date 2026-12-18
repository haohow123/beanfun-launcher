import { TriangleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"

interface StaleHintProps {
  subject: string
  isFetching: boolean
  onRetry: () => void
}

export function StaleHint({ subject, isFetching, onRetry }: StaleHintProps) {
  return (
    <output className="flex items-center gap-1 text-xs text-warning">
      <TriangleAlert className="size-3.5" />
      <span className="min-w-0">{subject}讀取失敗，顯示的是上次的資料</span>
      <Button variant="outline" size="xs" className="shrink-0 text-foreground" disabled={isFetching} onClick={onRetry}>
        {isFetching ? "重試中…" : "重試"}
      </Button>
    </output>
  )
}
