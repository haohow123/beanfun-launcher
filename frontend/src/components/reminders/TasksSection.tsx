import { type CheckResult, type Overview, TaskOwner, type Tasks } from "@bindings/reminders"
import { ReminderNotice, STALE_TASKS_TEXT } from "@/components/reminders/ReminderNotice"
import { TASKS_SECTION_ID, useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { Button } from "@/components/ui/button"
import { timesText } from "@/lib/reminderTasks"
import { SEGMENTED_GROUP_CLASS, SEGMENTED_OPTION_CLASS } from "@/lib/segmented"
import { cn } from "@/lib/utils"

function cannotInstall(check: CheckResult): string {
  if (!check.ok) return "設定檔沒有問題後才能用 Windows 排程。"
  if (check.times.length === 0) return "設定檔裡沒有還會再發的提醒，沒有排程可以建立。"
  return ""
}

function Installed({ tasks, check, hasFile }: { tasks: Tasks; check: CheckResult; hasFile: boolean }) {
  const { openTasks } = useReminderDialogs()
  return (
    <>
      {tasks.stale && <ReminderNotice>{STALE_TASKS_TEXT}</ReminderNotice>}
      <div className="flex items-center gap-2">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />
        <span className="min-w-0 flex-1 text-xs text-pretty text-muted-foreground">
          已安裝 {tasks.count} 個排程{timesText(tasks.times)}
        </span>
        {hasFile && (
          <Button variant={tasks.stale ? "default" : "outline"} size="sm" disabled={cannotInstall(check) !== ""} onClick={() => openTasks("install")}>
            重新安裝…
          </Button>
        )}
      </div>
    </>
  )
}

export function FromElsewhere({ tasks }: { tasks: Tasks }) {
  const { openTasks } = useReminderDialogs()
  return (
    <ReminderNotice>
      <span className="min-w-0 flex-1">
        {tasks.locked
          ? `電腦上有 ${tasks.count} 個一般權限刪不掉的提醒排程，launcher 沒辦法取代，先不發。`
          : `電腦上有 ${tasks.count} 個從別的地方裝的提醒排程${timesText(tasks.times)}，launcher 先不發，避免重複。`}
      </span>
      <Button variant="outline" size="sm" className="text-foreground" onClick={() => openTasks(tasks.locked ? "admin" : "remove")}>
        {tasks.locked ? "怎麼處理" : "改由 launcher 發送…"}
      </Button>
    </ReminderNotice>
  )
}

interface MethodProps {
  overview: Overview | undefined
  hasFile: boolean
  isOn: boolean
}

export function MethodSection({ overview, hasFile, isOn }: MethodProps) {
  const { openTasks } = useReminderDialogs()
  const tasks = overview?.tasks
  const isScheduled = tasks?.owner === TaskOwner.TasksLauncher
  const blocker = overview ? cannotInstall(overview.check) : ""
  const canPickWindows = blocker === "" && !tasks?.locked
  return (
    <fieldset
      id={TASKS_SECTION_ID}
      tabIndex={-1}
      disabled={!isOn || !hasFile || !overview}
      className="flex min-w-0 flex-col gap-2 outline-hidden"
    >
      <legend className="mb-1.5 text-sm font-medium">發送方式</legend>
      <div className={cn(SEGMENTED_GROUP_CLASS, "grid-cols-2")}>
        <label className={SEGMENTED_OPTION_CLASS}>
          <input
            type="radio"
            name="reminders-method"
            className="sr-only"
            checked={!isScheduled}
            onChange={() => openTasks(tasks?.locked ? "admin" : "remove")}
          />
          launcher 開著時
        </label>
        <label className={SEGMENTED_OPTION_CLASS}>
          <input
            type="radio"
            name="reminders-method"
            className="sr-only"
            checked={isScheduled}
            disabled={!isScheduled && !canPickWindows}
            onChange={() => openTasks("install")}
          />
          Windows 排程
        </label>
      </div>
      {isScheduled && tasks && overview && <Installed tasks={tasks} check={overview.check} hasFile={hasFile} />}
      {!isScheduled && isOn && tasks?.owner !== TaskOwner.TasksOther && (
        <p className="text-xs text-pretty text-muted-foreground">
          {hasFile && blocker ? blocker : "launcher 開著時才發，關掉的期間不會發。要關掉 launcher 也發，選「Windows 排程」。"}
        </p>
      )}
    </fieldset>
  )
}
