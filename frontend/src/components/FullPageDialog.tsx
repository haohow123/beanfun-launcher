import { ChevronLeft } from "lucide-react"
import { type ComponentProps, type ReactNode, useId } from "react"

import { TitleBar } from "@/components/layout/TitleBar"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface FullPageDialogProps extends Omit<ComponentProps<"dialog">, "title"> {
  title: ReactNode
  action?: ReactNode
}

function focusWhenDialogOpens(button: HTMLElement | null) {
  button?.setAttribute("autofocus", "")
}

export function FullPageDialog({ title, action, className, children, ...props }: FullPageDialogProps) {
  const titleId = useId()
  return (
    <dialog aria-labelledby={titleId} className={cn("full-page-dialog flex-col bg-background text-foreground backdrop:bg-scrim/30", className)} {...props}>
      <div tabIndex={-1} className="flex min-h-0 flex-1 scroll-pt-16 flex-col overflow-y-auto outline-hidden">
        <div className="sticky top-0 z-10 flex shrink-0 items-center gap-2 border-b bg-background px-4 py-3">
          <form method="dialog">
            <Button type="submit" variant="outline" size="sm" ref={focusWhenDialogOpens}>
              <ChevronLeft />
              返回
            </Button>
          </form>
          <h1 id={titleId} className="min-w-0 flex-1 truncate text-base font-semibold">
            {title}
          </h1>
          {action}
        </div>
        {children}
      </div>
      <TitleBar className="order-first" />
    </dialog>
  )
}
