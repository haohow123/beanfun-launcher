import { Bell, BellOff, ChevronRight } from "lucide-react"
import { type ReactNode } from "react"

import { Channel, type State, TaskOwner } from "@bindings/reminders"
import { LOCKED_TASKS_TEXT, ReminderNotice, STALE_TASKS_TEXT, TASKS_SEND_TEXT } from "@/components/reminders/ReminderNotice"
import { useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { Button } from "@/components/ui/button"
import { friendlyError, isNoDesktopUser } from "@/lib/errors"
import { cardSummary, isFileMissing, MISSING_FILE_TEXT, pollName } from "@/lib/reminders"
import { cn } from "@/lib/utils"
import { type TasksDialogKind } from "@/state/reminders"
import { useHideReminderCardMutation, useRemindersOverviewQuery, useRemindersStateQuery, useSetRemindersEnabledMutation } from "@/queries/reminders"

const NAME = "遊戲重置提醒"

export const REMINDER_CARD_ID = "reminder-card"

interface RowProps {
  title: string
  detail?: string
  off?: boolean
  className?: string
}

function CardRow({ title, detail, off = false, className }: RowProps) {
  const { openUpcoming } = useReminderDialogs()
  return (
    <button
      id={REMINDER_CARD_ID}
      type="button"
      onClick={openUpcoming}
      className={cn(
        "flex min-w-0 items-center gap-3 px-3 py-2.5 text-left outline-highlight -outline-offset-2 hover:bg-hover focus-visible:outline-2",
        className,
      )}
    >
      {off ? <BellOff className="size-4 shrink-0 text-dim" /> : <Bell className="size-4 shrink-0" />}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-semibold">{title}</span>
        {detail && <span className={cn("text-xs text-muted-foreground", !off && "truncate")}>{detail}</span>}
      </span>
      {!off && <ChevronRight className="size-4 shrink-0 text-dim" />}
    </button>
  )
}

function ProblemCard({ children }: { children: ReactNode }) {
  return (
    <div className="panel flex flex-col overflow-clip">
      <CardRow title={NAME} />
      <ReminderNotice className="mx-3 mb-3 px-2.5">{children}</ReminderNotice>
    </div>
  )
}

function TasksProblemCard({ text, action, kind }: { text: string; action: string; kind: TasksDialogKind }) {
  const { openTasks } = useReminderDialogs()
  return (
    <ProblemCard>
      <span className="min-w-0 flex-1 text-pretty">{text}</span>
      <Button variant="outline" size="sm" className="text-foreground" onClick={() => openTasks(kind)}>
        {action}
      </Button>
    </ProblemCard>
  )
}

function MissingFileCard() {
  const { openManage } = useReminderDialogs()
  return (
    <ProblemCard>
      <span className="min-w-0 flex-1 text-pretty">{MISSING_FILE_TEXT}</span>
      <Button variant="outline" size="sm" className="text-foreground" onClick={openManage}>
        重新選擇
      </Button>
    </ProblemCard>
  )
}

function SetupCard() {
  const { openManage } = useReminderDialogs()
  const hide = useHideReminderCardMutation()
  return (
    <div className="panel flex flex-col gap-1 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <Bell className="mr-1 size-4 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-semibold">{NAME}</span>
          <span className="text-xs text-muted-foreground">每天整理待辦，活動到點提醒你</span>
        </div>
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => hide.mutate()}>
          不需要
        </Button>
        <Button variant="outline" size="sm" onClick={openManage}>
          設定
        </Button>
      </div>
      {hide.isError && (
        <p role="alert" className="text-xs text-destructive">
          {friendlyError(hide.error)}
        </p>
      )}
    </div>
  )
}

function OffCard({ channel }: { channel: Channel }) {
  const setEnabled = useSetRemindersEnabledMutation()
  return (
    <div className="panel flex flex-col overflow-clip">
      <div className="flex items-center gap-2 pr-3">
        <CardRow off className="flex-1" title="提醒已關閉" detail={`接下來 7 天的${pollName(channel)}、通知和活動都不會發送`} />
        <Button variant="outline" size="sm" disabled={setEnabled.isPending} onClick={() => setEnabled.mutate(true)}>
          開啟
        </Button>
      </div>
      {setEnabled.isError && (
        <p role="alert" className="px-3 pb-2.5 text-xs text-destructive">
          {friendlyError(setEnabled.error)}
        </p>
      )}
    </div>
  )
}

function loadFailureText(error: unknown): string {
  if (isNoDesktopUser(error)) return "這次開啟時找不到 Windows 桌面，提醒先暫停。重新開啟 launcher 就會恢復。"
  return "讀不到提醒設定，點開可以重試。"
}

function ConfiguredCard({ state }: { state: State }) {
  const overview = useRemindersOverviewQuery()
  if (!overview.data) {
    if (!state.enabled && !state.scheduled) return <OffCard channel={Channel.$zero} />
    if (overview.isError) return <ProblemCard>{loadFailureText(overview.error)}</ProblemCard>
    return <CardRow className="panel" title={NAME} detail="讀取中…" />
  }
  const { tasks, check } = overview.data
  if (tasks.owner === TaskOwner.TasksOther) {
    if (tasks.locked) return <TasksProblemCard text={LOCKED_TASKS_TEXT} action="怎麼處理" kind="admin" />
    return <TasksProblemCard text={TASKS_SEND_TEXT} action="改由 launcher 發送…" kind="remove" />
  }
  if (!check.ok) return <ProblemCard>設定檔有問題，提醒不會發送。點開後到設定重新選擇。</ProblemCard>
  const isScheduled = tasks.owner === TaskOwner.TasksLauncher
  if (isScheduled && tasks.stale) return <TasksProblemCard text={STALE_TASKS_TEXT} action="重新安裝…" kind="install" />
  if (!state.enabled && !isScheduled) return <OffCard channel={check.channel} />
  return <CardRow className="panel" {...cardSummary(check, overview.dataUpdatedAt)} />
}

export function ReminderCard() {
  const { data: state } = useRemindersStateQuery()
  if (!state) return null
  if (state.hasFile) return <ConfiguredCard state={state} />
  if (isFileMissing(state) && (state.enabled || !state.cardHidden)) return <MissingFileCard />
  if (state.cardHidden) return null
  return <SetupCard />
}
