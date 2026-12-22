import { type ComponentProps } from "react"

import { TitleBar } from "@/components/layout/TitleBar"

export function ConfirmDialog({ children, ...props }: ComponentProps<"dialog">) {
  return (
    <dialog className="confirm-dialog flex-col bg-scrim/50 text-foreground backdrop:bg-transparent" {...props}>
      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        <div className="flex max-h-full w-full flex-col gap-4 overflow-y-auto rounded-xl border bg-panel p-4 shadow-lg">{children}</div>
      </div>
      <TitleBar className="order-first" />
    </dialog>
  )
}
