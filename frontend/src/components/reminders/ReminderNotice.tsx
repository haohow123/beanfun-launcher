import { type ReactNode } from "react"

import { cn } from "@/lib/utils"

export const TASKS_SEND_TEXT = "電腦上已經有別的地方裝的提醒排程，launcher 先不發，避免重複。"
export const LOCKED_TASKS_TEXT = "電腦上有一般權限刪不掉的提醒排程，launcher 沒辦法取代，先不發。"
export const STALE_TASKS_TEXT = "Windows 排程還沒更新，可能照舊的設定發，或有些時間不會發。"

export function ReminderNotice({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex items-center gap-2 rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-xs text-warning", className)}>{children}</div>
  )
}

export function ReminderProblems({ title, errors, children }: { title: string; errors: string[]; children: ReactNode }) {
  return (
    <div role="alert" className="flex flex-col gap-1.5 rounded-md border border-danger/40 bg-danger/15 px-3 py-2.5 text-xs text-danger">
      <strong className="text-sm font-semibold">{title}</strong>
      <ul className="flex list-disc flex-col gap-0.5 pl-4.5 break-words select-text">
        {errors.map((error) => (
          <li key={error}>{error}</li>
        ))}
      </ul>
      <span>{children}</span>
    </div>
  )
}
