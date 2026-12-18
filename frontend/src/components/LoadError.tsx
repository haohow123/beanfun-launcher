import { Button } from "@/components/ui/button"
import { friendlyError } from "@/lib/errors"
import { cn } from "@/lib/utils"

interface LoadErrorProps {
  subject: string
  error: unknown
  onRetry: () => void
  isRetrying?: boolean
  size?: "default" | "sm"
  className?: string
}

function LoadErrorMessage({ subject, error, isRetrying }: Pick<LoadErrorProps, "subject" | "error" | "isRetrying">) {
  if (isRetrying) {
    return <p className="text-center text-sm text-pretty break-words text-muted-foreground">重新讀取{subject}中…</p>
  }
  return (
    <p role="alert" className="text-center text-sm text-pretty break-words text-destructive">
      讀不到{subject}：{friendlyError(error)}
    </p>
  )
}

export function LoadError({ subject, error, onRetry, isRetrying = false, size = "default", className }: LoadErrorProps) {
  return (
    <div className={cn("flex flex-col items-center gap-2", className)}>
      <LoadErrorMessage subject={subject} error={error} isRetrying={isRetrying} />
      <Button variant="outline" size={size} disabled={isRetrying} onClick={onRetry}>
        {isRetrying ? "重試中…" : "重試"}
      </Button>
    </div>
  )
}
