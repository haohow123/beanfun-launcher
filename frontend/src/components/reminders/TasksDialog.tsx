import { Clipboard } from "@wailsio/runtime"
import { useAtomValue } from "jotai"
import { type ReactNode, useState } from "react"

import { type ApplyResult, type RemoveResult, type Overview, TaskOwner } from "@bindings/reminders"
import { ConfirmDialog } from "@/components/ConfirmDialog"
import { ReminderProblems } from "@/components/reminders/ReminderNotice"
import { keepFocusOnCard } from "@/components/reminders/UpcomingDialog"
import { TASKS_DIALOG_ID, TASKS_SECTION_ID, useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { Button } from "@/components/ui/button"
import { friendlyError, isTasksLocked } from "@/lib/errors"
import { REMOVE_TASKS_COMMAND, installPoints, removePoints, takeOverPoints } from "@/lib/reminderTasks"
import { cn } from "@/lib/utils"
import { useInstallTasksMutation, useRemindersOverviewQuery, useRemindersStateQuery, useRemoveTasksMutation } from "@/queries/reminders"
import { tasksDialogAtom } from "@/state/reminders"

const TITLE_ID = "reminders-tasks-title"
const SCRIPTS_FOLDER = String.raw`%LOCALAPPDATA%\beanfun-launcher\reminders` + "\\"

function focusFirst(button: HTMLElement | null) {
  if (!button) return
  button.setAttribute("autofocus", "")
  if (button.closest("dialog")?.open) button.focus()
}

function Path({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <code className="rounded-md bg-slot px-2 py-1.5 font-mono text-xs break-all select-text">{children}</code>
    </div>
  )
}

function Points({ points }: { points: string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-4.5 text-sm text-pretty">
      {points.map((point) => (
        <li key={point}>{point}</li>
      ))}
    </ul>
  )
}

function Outcome({ failed, result, error }: { failed: string; result: ApplyResult | RemoveResult | undefined; error: unknown }) {
  const { openTasks } = useReminderDialogs()
  if (error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-1 text-xs text-destructive">
        {friendlyError(error)}
        {isTasksLocked(error) && (
          <Button variant="link" size="xs" className="h-6 rounded-sm px-0 text-inherit underline" onClick={() => openTasks("admin")}>
            怎麼移除
          </Button>
        )}
      </div>
    )
  }
  if (!result || result.ok) return null
  return (
    <ReminderProblems title={failed} errors={result.errors}>
      排程可能只改了一部分，關掉這個視窗後看目前的狀態。
    </ReminderProblems>
  )
}

interface ConfirmProps {
  title: string
  points: string[]
  path?: { label: string; value: string }
  busy?: boolean
  outcome?: ReactNode
  action: ReactNode
}

function Confirm({ title, points, path, busy = false, outcome, action }: ConfirmProps) {
  const { closeTasks } = useReminderDialogs()
  return (
    <>
      <h1 id={TITLE_ID} className="text-base font-semibold">
        {title}
      </h1>
      <Points points={points} />
      {path && <Path label={path.label}>{path.value}</Path>}
      {outcome}
      <div className="flex justify-end gap-2">
        <Button ref={focusFirst} variant="outline" size="sm" disabled={busy} onClick={closeTasks}>
          取消
        </Button>
        {action}
      </div>
    </>
  )
}

function InstallBlocked({ count }: { count: number }) {
  const { openTasks } = useReminderDialogs()
  return (
    <div role="alert" className="flex flex-col items-start gap-1 rounded-md border border-danger/40 bg-danger/15 px-3 py-2.5 text-xs text-danger">
      <strong className="text-sm font-semibold">現在不能安裝</strong>
      <span>電腦上有 {count} 個提醒排程，一般權限刪不掉，可能是用系統管理員身分裝的。先把它們移除，再回來安裝。</span>
      <Button variant="link" size="xs" className="h-6 rounded-sm px-0 text-inherit underline" onClick={() => openTasks("admin")}>
        怎麼移除
      </Button>
    </div>
  )
}

function Install({ overview }: { overview: Overview }) {
  const { closeTasks } = useReminderDialogs()
  const install = useInstallTasksMutation()
  const { tasks, check } = overview
  const count = check.times.length

  function run() {
    install.mutate(tasks.owner, {
      onSuccess: (result) => {
        if (result.ok) closeTasks()
      },
    })
  }

  return (
    <Confirm
      title={tasks.owner === TaskOwner.TasksLauncher ? "重新安裝 Windows 排程？" : "改用 Windows 排程？"}
      points={installPoints(tasks, check)}
      path={{ label: "腳本和設定快照放在", value: SCRIPTS_FOLDER }}
      busy={install.isPending}
      outcome={tasks.locked ? <InstallBlocked count={tasks.count} /> : <Outcome failed="安裝沒有完成" result={install.data} error={install.error} />}
      action={
        <Button
          size="sm"
          focusableWhenDisabled={install.isPending}
          disabled={tasks.locked || install.isPending}
          className="data-disabled:opacity-50"
          onClick={run}
        >
          {install.isPending ? "建立中…" : `建立 ${count} 個排程`}
        </Button>
      }
    />
  )
}

function removeLabel(isPending: boolean, isTakeOver: boolean, keepsSending: boolean, count: number): string {
  if (isPending) return "移除中…"
  if (isTakeOver) return "移除並改由 launcher 發送"
  return keepsSending ? `移除 ${count} 個排程` : "移除排程並停止發送"
}

function removeTitle(isTakeOver: boolean, keepsSending: boolean): string {
  if (isTakeOver) return "改由 launcher 發送？"
  return keepsSending ? "改回 launcher 開著時發送？" : "停止發送提醒？"
}

function Remove({ overview, keepsSending }: { overview: Overview; keepsSending: boolean }) {
  const { closeTasks } = useReminderDialogs()
  const remove = useRemoveTasksMutation()
  const { tasks } = overview
  const isTakeOver = tasks.owner !== TaskOwner.TasksLauncher

  function run() {
    remove.mutate(
      { owner: tasks.owner, resume: keepsSending },
      {
        onSuccess: (result) => {
          if (result.ok) closeTasks()
        },
      },
    )
  }

  return (
    <Confirm
      title={removeTitle(isTakeOver, keepsSending)}
      points={isTakeOver ? takeOverPoints(tasks) : removePoints(tasks, keepsSending)}
      path={isTakeOver && tasks.script ? { label: "這些排程執行的是", value: tasks.script } : undefined}
      busy={remove.isPending}
      outcome={<Outcome failed="移除沒有完成" result={remove.data} error={remove.error} />}
      action={
        <Button
          size="sm"
          className={cn("data-disabled:opacity-50", !isTakeOver && "bg-danger-solid text-on-danger-solid hover:bg-danger-solid/90")}
          focusableWhenDisabled={remove.isPending}
          disabled={remove.isPending}
          onClick={run}
        >
          {removeLabel(remove.isPending, isTakeOver, keepsSending, tasks.count)}
        </Button>
      }
    />
  )
}

function Admin() {
  const { closeTasks } = useReminderDialogs()
  const overview = useRemindersOverviewQuery()
  const [copied, setCopied] = useState("")
  const [checked, setChecked] = useState("")
  const count = overview.data?.tasks.count ?? 0

  async function copy() {
    try {
      await Clipboard.SetText(REMOVE_TASKS_COMMAND)
      setCopied("已複製")
    } catch {
      setCopied("複製失敗，請自己選取文字複製")
    }
  }

  async function recheck() {
    setChecked("")
    const { data, error } = await overview.refetch()
    if (error) setChecked(`檢查沒有完成：${friendlyError(error)}`)
    else if (data?.tasks.locked) setChecked(`還有 ${data.tasks.count} 個排程刪不掉，照步驟再做一次。`)
    else closeTasks()
  }

  return (
    <>
      <h1 id={TITLE_ID} className="text-base font-semibold">
        這些排程要用系統管理員身分移除
      </h1>
      <Points
        points={[
          `${count > 0 ? `電腦上有 ${count} 個提醒排程` : "工作排程器裡放提醒排程的資料夾"}，一般權限只能讀、不能刪，可能是用系統管理員身分裝的。`,
          "launcher 不會自己要求系統管理員權限，請照下面的步驟手動移除一次。",
        ]}
      />
      <ol className="flex list-decimal flex-col gap-2 pl-4.5 text-sm text-pretty">
        <li>
          按 Win＋R，輸入 <code className="font-mono text-xs select-text">powershell -NoProfile</code>，按 Ctrl＋Shift＋Enter，以系統管理員身分開啟。
        </li>
        <li>
          貼上這行並按 Enter，只會刪除 \windows-discord-reminders\ 裡的排程：
          <div className="mt-1.5 flex items-start gap-2">
            <code className="min-w-0 flex-1 rounded-md bg-slot px-2 py-1.5 font-mono text-xs break-all select-text">{REMOVE_TASKS_COMMAND}</code>
            <Button variant="outline" size="sm" onClick={copy}>
              複製
            </Button>
          </div>
          <p aria-live="polite" className="text-xs text-muted-foreground not-empty:mt-1">
            {copied}
          </p>
        </li>
        <li>回到 launcher 按「重新檢查」。</li>
      </ol>
      <p aria-live="polite" className="text-xs text-warning empty:hidden">
        {checked}
      </p>
      <div className="flex justify-end gap-2">
        <Button ref={focusFirst} variant="outline" size="sm" onClick={closeTasks}>
          關閉
        </Button>
        <Button size="sm" focusableWhenDisabled disabled={overview.isFetching} className="data-disabled:opacity-50" onClick={recheck}>
          {overview.isFetching ? "檢查中…" : "重新檢查"}
        </Button>
      </div>
    </>
  )
}

function TasksContent() {
  const { kind } = useAtomValue(tasksDialogAtom)
  const { data: state } = useRemindersStateQuery()
  const { data: latest } = useRemindersOverviewQuery()
  const [seen] = useState(latest)
  if (kind === "admin") return <Admin />
  if (!seen) return null
  if (kind === "install") return <Install overview={seen} />
  return <Remove overview={seen} keepsSending={kind === "remove" && (state?.hasFile ?? false)} />
}

function keepFocusNearby() {
  if (document.activeElement === document.body) document.getElementById(TASKS_SECTION_ID)?.focus()
  keepFocusOnCard()
}

export function TasksDialog() {
  const { kind, visit } = useAtomValue(tasksDialogAtom)
  return (
    <ConfirmDialog id={TASKS_DIALOG_ID} aria-labelledby={TITLE_ID} onClose={keepFocusNearby}>
      {visit > 0 && <TasksContent key={`${visit} ${kind}`} />}
    </ConfirmDialog>
  )
}
