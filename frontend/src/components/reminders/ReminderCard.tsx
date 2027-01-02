import { Bell, BellOff, ChevronRight, TriangleAlert } from "lucide-react"
import { type ReactNode } from "react"

import { type State } from "@bindings/reminders"
import { OpenEditorError } from "@/components/reminders/OpenEditor"
import { ReminderNotice } from "@/components/reminders/ReminderNotice"
import { keepFocusAfterRender, REMINDER_CARD_ID, useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { Button } from "@/components/ui/button"
import { friendlyError, isListRefused, isNoDesktopUser } from "@/lib/errors"
import {
  dayOf,
  hasNothingUpcoming,
  isFileMissing,
  isSending,
  MISSING_FILE_TEXT,
  NOT_DOWNLOADED_TEXT,
  NOTHING_UPCOMING_TEXT,
  progressText,
  taskProgress,
  type TaskProgress,
  usesDefaultList,
} from "@/lib/reminders"
import { useLastSettled } from "@/lib/useLastSettled"
import { cn } from "@/lib/utils"
import {
  useDefaultListMutation,
  useDismissTasksRemovedMutation,
  useHideReminderCardMutation,
  useOpenReleasesMutation,
  useRemindersOverviewQuery,
  useRemindersStateQuery,
} from "@/queries/reminders"

const NAME = "活動與提醒"

interface RowProps {
  title: string
  rest?: string
  detail?: string
  off?: boolean
  className?: string
}

function CardRow({ title, rest, detail, off = false, className }: RowProps) {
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
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="shrink-0 text-sm font-semibold">{title}</span>
          {rest && <span className="truncate text-xs/4.5">{rest}</span>}
        </span>
        {detail && <span className="truncate text-xs/4.5 text-dim">{detail}</span>}
        {off && <span className="sr-only">目前不會發提醒</span>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-dim" />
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

interface ActionCardProps {
  title: string
  detail?: string
  error?: ReactNode
  openError?: ReactNode
  isWarning?: boolean
  children: ReactNode
}

function ActionCard({ title, detail, error, openError, isWarning = false, children }: ActionCardProps) {
  return (
    <div className="panel flex flex-col gap-1.5 px-3 py-2.5">
      <div className="flex items-center gap-3">
        {isWarning ? <TriangleAlert className="size-4 shrink-0 text-warning" /> : <Bell className="size-4 shrink-0" />}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm font-semibold">{title}</span>
          {detail && <span className="text-xs text-pretty text-muted-foreground">{detail}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-2">{children}</div>
      </div>
      {error && (
        <p role="alert" className="pl-7 text-xs text-destructive">
          {error}
        </p>
      )}
      {openError && <div className="pl-7">{openError}</div>}
    </div>
  )
}

function DownloadCard({ state }: { state: State }) {
  const download = useDefaultListMutation()
  const hide = useHideReminderCardMutation()
  const releases = useOpenReleasesMutation()
  const isAgreed = usesDefaultList(state)
  const isBusy = download.isPending || hide.isPending
  const failure = download.error ?? hide.error ?? (state.updateError ? new Error(state.updateError) : undefined)
  const isRefused = isListRefused(failure)

  function start() {
    void download.mutateAsync().then(
      () => keepFocusAfterRender(REMINDER_CARD_ID),
      () => undefined,
    )
  }

  function label(): string {
    if (download.isPending) return "下載中…"
    return isAgreed ? "重試" : "顯示清單"
  }

  return (
    <ActionCard
      title={isAgreed ? NOT_DOWNLOADED_TEXT : "近期的活動和待辦"}
      detail={isAgreed ? undefined : "從 haohow123.github.io 下載清單，之後每天自動更新，不會送出你的任何資料。"}
      error={failure && `${friendlyError(failure)}${isRefused ? "。" : ""}`}
      openError={releases.isError && <OpenEditorError editor={releases} />}
    >
      {!isAgreed && (
        <Button
          variant="ghost"
          size="sm"
          focusableWhenDisabled
          disabled={isBusy}
          className="text-muted-foreground data-disabled:opacity-50"
          onClick={() => hide.mutate()}
        >
          不需要
        </Button>
      )}
      {isRefused ? (
        <Button id={REMINDER_CARD_ID} variant="outline" size="sm" onClick={() => releases.mutate()}>
          開啟下載頁
        </Button>
      ) : (
        <Button id={REMINDER_CARD_ID} variant="outline" size="sm" focusableWhenDisabled disabled={isBusy} className="data-disabled:opacity-50" onClick={start}>
          {label()}
        </Button>
      )}
    </ActionCard>
  )
}

function RefusedCard({ count }: { count: number }) {
  const { openManage } = useReminderDialogs()
  return (
    <ActionCard isWarning title={`自訂清單有 ${count} 個問題，沒有套用`}>
      <Button id={REMINDER_CARD_ID} variant="outline" size="sm" onClick={openManage}>
        設定
      </Button>
    </ActionCard>
  )
}

function loadFailureText(error: unknown): string {
  if (isNoDesktopUser(error)) return "這次開啟時找不到 Windows 桌面，提醒先暫停。重新開啟 launcher 就會恢復。"
  return "讀不到提醒設定，點開可以重試。"
}

function tasksTitle(progress: TaskProgress): string {
  if (progress.tasks.length === 0) return "今天沒有待辦"
  if (progress.left.length === 0) return "今天的待辦都完成了"
  return `今天的待辦 ${progressText(progress)}`
}

function ConfiguredCard({ state }: { state: State }) {
  const overview = useRemindersOverviewQuery()
  const loadFailure = useLastSettled(overview.error, overview.isPending)
  if (!overview.data) {
    if (loadFailure) return <ProblemCard>{loadFailureText(loadFailure)}</ProblemCard>
    return <CardRow className="panel" title={NAME} detail="讀取中…" />
  }
  const { check } = overview.data
  if (!check.ok) return <ProblemCard>清單有問題，提醒不會發送。點開後到設定看是哪裡。</ProblemCard>
  const off = !isSending(state)
  if (hasNothingUpcoming(check)) return <CardRow className="panel" off={off} title={NOTHING_UPCOMING_TEXT} detail="點開看怎麼新增" />
  const progress = taskProgress(check, state, dayOf(overview.dataUpdatedAt))
  return <CardRow className="panel" off={off} title={tasksTitle(progress)} rest={progress.left.join("・")} detail="看進行中和接下來的活動" />
}

function TasksRemovedNote({ count }: { count: number }) {
  const dismiss = useDismissTasksRemovedMutation()
  return (
    <div className="flex flex-col gap-1 rounded-md border bg-panel px-3 py-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-pretty">launcher 不再用 Windows 排程發提醒，已移除之前裝的 {count} 個排程。之後 launcher 開著時才會發。</span>
        <Button variant="outline" size="sm" disabled={dismiss.isPending} onClick={() => dismiss.mutate()}>
          知道了
        </Button>
      </div>
      {dismiss.isError && (
        <p role="alert" className="text-destructive">
          {friendlyError(dismiss.error)}
        </p>
      )}
    </div>
  )
}

function CurrentCard({ state }: { state: State }) {
  if (state.hasFile) return <ConfiguredCard state={state} />
  if (isFileMissing(state) && (isSending(state) || !state.cardHidden)) return <MissingFileCard />
  if (state.refused.length > 0 && !usesDefaultList(state)) return <RefusedCard count={state.refused.length} />
  if (state.cardHidden && !usesDefaultList(state)) return null
  return <DownloadCard state={state} />
}

export function ReminderCard() {
  const { data: state } = useRemindersStateQuery()
  if (!state) return null
  return (
    <>
      {state.tasksRemoved > 0 && <TasksRemovedNote count={state.tasksRemoved} />}
      <CurrentCard state={state} />
    </>
  )
}
