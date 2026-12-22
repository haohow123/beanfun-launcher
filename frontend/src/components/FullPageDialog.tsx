import { X } from "lucide-react"
import { type ComponentProps, type ReactNode, useId } from "react"

import { TitleBar } from "@/components/layout/TitleBar"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface FullPageDialogProps extends Omit<ComponentProps<"dialog">, "title"> {
  title: ReactNode
}

export function FullPageDialog({ title, className, children, ...props }: FullPageDialogProps) {
  const titleId = useId()
  return (
    <dialog aria-labelledby={titleId} className={cn("full-page-dialog flex-col bg-background text-foreground backdrop:bg-scrim/30", className)} {...props}>
      <div className="flex items-center gap-2 border-b p-4">
        <h1 id={titleId} className="min-w-0 flex-1 truncate text-base font-semibold">
          {title}
        </h1>
        <form method="dialog">
          <Button type="submit" variant="ghost" size="icon-sm" aria-label="關閉">
            <X />
          </Button>
        </form>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
      <TitleBar className="order-first" />
    </dialog>
  )
}
