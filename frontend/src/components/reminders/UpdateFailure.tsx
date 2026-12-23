import { TriangleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"

interface UpdateFailureProps {
  text: string
  isRetrying: boolean
  onRetry: () => void
}

export function UpdateFailure({ text, isRetrying, onRetry }: UpdateFailureProps) {
  return (
    <div role="alert" className="flex items-center gap-1 text-xs text-warning">
      <TriangleAlert className="size-3.5 shrink-0" />
      <span className="min-w-0 text-pretty">{text}</span>
      <Button
        variant="outline"
        size="xs"
        focusableWhenDisabled
        disabled={isRetrying}
        className="shrink-0 text-foreground data-disabled:opacity-50"
        onClick={onRetry}
      >
        {isRetrying ? "重試中…" : "重試"}
      </Button>
    </div>
  )
}
