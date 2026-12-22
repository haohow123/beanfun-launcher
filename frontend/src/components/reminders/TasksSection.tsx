import { type CheckResult, type Overview, TaskOwner, type Tasks } from "@bindings/reminders"
import { ReminderNotice } from "@/components/reminders/ReminderNotice"
import { TASKS_SECTION_ID, useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { Button } from "@/components/ui/button"
import { timesText } from "@/lib/reminderTasks"
import { cn } from "@/lib/utils"

function cannotInstall(check: CheckResult): string {
  if (!check.ok) return "設定檔沒有問題後才能安裝。"
  if (check.times.length === 0) return "設定檔裡沒有還會再發的提醒，沒有排程可以建立。"
  return ""
}

function Installed({ tasks, check, hasFile }: { tasks: Tasks; check: CheckResult; hasFile: boolean }) {
  const { openTasks } = useReminderDialogs()
  return (
    <>
      <div className="flex items-baseline gap-2 text-xs text-muted-foreground">
        <span aria-hidden className="size-1.5 shrink-0 -translate-y-px rounded-full bg-success" />
        <span>
          已安裝 {tasks.count} 個排程{timesText(tasks.times)}
          {!tasks.locked && "・一般權限"}
        </span>
      </div>
      {tasks.stale && <ReminderNotice>排程還沒更新，可能照舊的設定發，或有些時間不會發。重新安裝後就會照目前的設定檔。</ReminderNotice>}
      <div className="flex gap-2">
        {hasFile && (
          <Button variant={tasks.stale ? "default" : "outline"} size="sm" disabled={cannotInstall(check) !== ""} onClick={() => openTasks("install")}>
            重新安裝…
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="border-danger/40 text-danger hover:text-danger"
          onClick={() => openTasks(tasks.locked ? "admin" : "remove")}
        >
          從 Windows 移除…
        </Button>
      </div>
      {hasFile && cannotInstall(check) && <p className="text-xs text-muted-foreground">{cannotInstall(check)}</p>}
    </>
  )
}

function FromElsewhere({ tasks }: { tasks: Tasks }) {
  const { openTasks } = useReminderDialogs()
  return (
    <ReminderNotice>
      <span className="min-w-0 flex-1">
        {tasks.locked
          ? `電腦上有 ${tasks.count} 個一般權限刪不掉的提醒排程，launcher 沒辦法取代。`
          : `電腦上有 ${tasks.count} 個從別的地方裝的提醒排程${timesText(tasks.times)}。`}
      </span>
      <Button variant="outline" size="sm" className="text-foreground" onClick={() => openTasks(tasks.locked ? "admin" : "remove")}>
        {tasks.locked ? "怎麼處理" : "改由 launcher 發送…"}
      </Button>
    </ReminderNotice>
  )
}

function NotInstalled({ overview, hasFile }: { overview: Overview | undefined; hasFile: boolean }) {
  const { openTasks } = useReminderDialogs()
  const blocker = hasFile && overview ? cannotInstall(overview.check) : ""
  return (
    <>
      <p className="text-xs text-pretty text-muted-foreground">在工作排程器建立排程，關掉 launcher 也會發。安裝後「跟著 launcher」會自動關閉。</p>
      {overview?.tasks.owner === TaskOwner.TasksOther && <FromElsewhere tasks={overview.tasks} />}
      <Button
        variant="outline"
        size="sm"
        className={cn("self-start", !hasFile && "disabled:opacity-100 data-disabled:opacity-100")}
        disabled={!hasFile || !overview || blocker !== ""}
        onClick={() => openTasks("install")}
      >
        安裝到 Windows…
      </Button>
      {blocker && <p className="text-xs text-muted-foreground">{blocker}</p>}
    </>
  )
}

export function TasksSection({ overview, hasFile }: { overview: Overview | undefined; hasFile: boolean }) {
  return (
    <section
      id={TASKS_SECTION_ID}
      tabIndex={-1}
      aria-labelledby="reminders-tasks-heading"
      className="flex flex-col gap-2 border-t border-dashed pt-3 outline-hidden"
    >
      <h4 id="reminders-tasks-heading" className="text-sm font-medium">
        安裝到 Windows
      </h4>
      {overview?.tasks.owner === TaskOwner.TasksLauncher ? (
        <Installed tasks={overview.tasks} check={overview.check} hasFile={hasFile} />
      ) : (
        <NotInstalled overview={overview} hasFile={hasFile} />
      )}
    </section>
  )
}
