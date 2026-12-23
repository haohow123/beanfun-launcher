import { Window } from "@wailsio/runtime"
import { Minus, X } from "lucide-react"

import appIcon from "@/assets/app-icon-32.png"
import { isMacOS, isWindows } from "@/lib/platform"
import { cn } from "@/lib/utils"

const APP_TITLE = "Beanfun Launcher"
const windowButton = "flex h-8 w-[46px] items-center justify-center rounded-none text-dim outline-highlight -outline-offset-2 focus-visible:outline-2"

function minimiseWindow() {
  void Window.Minimise()
}

function closeWindow() {
  void Window.Close()
}

export function TitleBar({ className }: { className?: string }) {
  if (isWindows()) {
    return (
      <div className={cn("app-titlebar flex h-8 shrink-0 items-center bg-page", className)}>
        <img src={appIcon} alt="" draggable={false} className="ml-4 size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate pl-2 text-xs font-medium text-dim select-none">{APP_TITLE}</span>
        <fieldset aria-label="視窗控制" className="flex">
          <button
            type="button"
            aria-label="最小化"
            title="最小化"
            onClick={minimiseWindow}
            className={cn(windowButton, "hover:bg-hover active:bg-secondary-hover")}
          >
            <Minus className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="關閉視窗"
            title="關閉視窗"
            onClick={closeWindow}
            className={cn(windowButton, "hover:bg-danger-solid hover:text-on-danger-solid hover:outline-on-danger-solid active:bg-danger-solid/80")}
          >
            <X className="size-3.5" />
          </button>
        </fieldset>
      </div>
    )
  }
  if (isMacOS()) {
    return (
      <div className={cn("app-titlebar flex h-[50px] shrink-0 items-center bg-page pr-4 pl-24", className)}>
        <span className="text-xs font-medium text-dim select-none">{APP_TITLE}</span>
      </div>
    )
  }
  return null
}
