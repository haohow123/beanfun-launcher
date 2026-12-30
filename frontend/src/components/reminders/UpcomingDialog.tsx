import { useAtomValue } from "jotai"
import { Calendar, SlidersVertical, TriangleAlert } from "lucide-react"
import { type ReactNode, useId, useState } from "react"

import { type CheckResult, type State } from "@bindings/reminders"
import { FullPageDialog } from "@/components/FullPageDialog"
import { LoadError } from "@/components/LoadError"
import { OpenEditorButton, OpenEditorError } from "@/components/reminders/OpenEditor"
import { ReminderNotice } from "@/components/reminders/ReminderNotice"
import { keepFocusOn, REMINDER_CARD_ID, UPCOMING_DIALOG_ID, useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { StaleHint } from "@/components/StaleHint"
import { Button } from "@/components/ui/button"
import {
  type ActivityDay,
  activityDays,
  dayLabel,
  dayOf,
  hasNothingUpcoming,
  isFileMissing,
  laterTasks,
  MISSING_FILE_TEXT,
  NOTHING_UPCOMING_TEXT,
  progressText,
  taskProgress,
} from "@/lib/reminders"
import { friendlyError } from "@/lib/errors"
import { cn } from "@/lib/utils"
import { useOpenRemindersEditorMutation, useRemindersOverviewQuery, useRemindersStateQuery, useTaskTicks } from "@/queries/reminders"
import { upcomingVisitAtom } from "@/state/reminders"

const ONE_COLUMN_TASKS = 3
const DAY_ROW = "grid grid-cols-[72px_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1 px-3"
const DAY_LABEL = "font-display text-xs font-semibold tabular-nums"
const SECTION_HEADING = "border-l-4 border-brand-rim pl-2 text-sm font-semibold"

function SettingsLink({ children }: { children: ReactNode }) {
  const { openManage } = useReminderDialogs()
  return (
    <Button variant="link" size="xs" className="-my-1 h-6 rounded-sm px-0 text-inherit underline" onClick={openManage}>
      {children}
    </Button>
  )
}

function TaskList({ names }: { names: string[] }) {
  return (
    <ul className={cn("list-disc pl-4 text-sm leading-[22px] marker:text-dim", names.length > ONE_COLUMN_TASKS && "columns-2 gap-x-3")}>
      {names.map((name, index) => (
        <li key={`${index} ${name}`} className="break-inside-avoid text-balance break-words">
          {name}
        </li>
      ))}
    </ul>
  )
}

function TodayTasks({ check, state, today }: { check: CheckResult; state: State; today: string }) {
  const titleId = useId()
  const ticks = useTaskTicks(today)
  const progress = taskProgress(check, ticks.withUnsaved(state), today)
  const { tasks } = progress
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={titleId} className={SECTION_HEADING}>
          今天的待辦
          {tasks.length > 0 && (
            <>
              {" "}
              <span className="font-display tabular-nums">{progressText(progress)}</span>
            </>
          )}
        </h2>
        <span className="text-xs text-dim">{dayLabel(today)}</span>
      </div>
      {ticks.error !== undefined && (
        <p role="alert" className="px-3 text-xs text-pretty text-destructive">
          {friendlyError(ticks.error)}
        </p>
      )}
      {tasks.length > 0 ? (
        <ul className={cn("px-1.5 text-sm leading-[22px]", tasks.length > ONE_COLUMN_TASKS && "columns-2 gap-x-1")}>
          {tasks.map(({ name, isDone }, index) => (
            <li key={`${index} ${name}`} className="break-inside-avoid">
              <label className="flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-[3px] hover:bg-hover">
                <input
                  type="checkbox"
                  checked={isDone}
                  onChange={(event) => ticks.setDone(name, event.target.checked)}
                  className="peer mt-[3px] size-4 shrink-0 rounded-sm outline-offset-2 outline-highlight focus-visible:outline-2"
                />
                <span className="min-w-0 text-balance break-words peer-checked:text-dim peer-checked:line-through">{name}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-3 text-sm text-dim">今天沒有待辦</p>
      )}
    </section>
  )
}

function ActivityRows({ days, className }: { days: ActivityDay[]; className?: string }) {
  return (
    <dl className={className}>
      {days.map(({ day, label, isToday, lines }) => (
        <div key={day} className={cn(DAY_ROW, "border-t py-1.5 first:border-t-0")}>
          <dt className={DAY_LABEL}>
            {isToday ? (
              <span className="-my-px inline-block rounded-full border border-info/40 bg-info/15 px-1.5 font-sans leading-[18px] text-info">{label}</span>
            ) : (
              label
            )}
          </dt>
          {lines.map(({ time, names, note }) => (
            <dd key={`${time} ${note}`} className="col-start-2 flex flex-wrap items-baseline gap-x-2 text-sm leading-5">
              {time && <span className="font-display tabular-nums">{time}</span>}
              <span className="min-w-0 font-medium break-words">{names}</span>
              {note && <span className={cn("min-w-0 text-pretty break-words", !isToday && "text-dim")}>{note}</span>}
            </dd>
          ))}
        </div>
      ))}
    </dl>
  )
}

function Activities({ check, today }: { check: CheckResult; today: string }) {
  const [expanded, setExpanded] = useState(false)
  const titleId = useId()
  const beyondId = useId()
  const { within, beyond } = activityDays(check, today)
  const hasWithin = within.length > 0
  const hasBeyond = beyond.length > 0
  const showsAll = expanded && hasBeyond
  if (!hasWithin && !hasBeyond) return null
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className={SECTION_HEADING}>
          {showsAll ? "全部活動" : "兩週內的活動"}
        </h2>
        {hasBeyond && (
          <Button variant="outline" size="xs" aria-expanded={showsAll} aria-controls={beyondId} onClick={() => setExpanded(!showsAll)}>
            {showsAll ? "只看兩週" : "看全部"}
          </Button>
        )}
      </div>
      <div className={cn(hasWithin && "panel overflow-clip")}>
        {hasWithin && <ActivityRows days={within} />}
        {!hasWithin && !showsAll && <p className="px-3 text-sm text-dim">兩週內沒有活動</p>}
        {hasBeyond && (
          <div id={beyondId} className="collapsible" inert={!showsAll}>
            <div>
              <ActivityRows days={beyond} className={hasWithin ? "border-t" : "panel"} />
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function LaterTasks({ check, today }: { check: CheckResult; today: string }) {
  const titleId = useId()
  const days = laterTasks(check, today)
  if (days.length === 0) return null
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={titleId} className={SECTION_HEADING}>
          之後的待辦
        </h2>
        <span className="text-xs text-dim">7 天內，每天重複的只列第一次</span>
      </div>
      <div className="flex flex-col gap-2">
        {days.map(({ day, label, names }) => (
          <div key={day} className={DAY_ROW}>
            <h3 className={DAY_LABEL}>{label}</h3>
            <TaskList names={names} />
          </div>
        ))}
      </div>
    </section>
  )
}

function NothingUpcoming() {
  const editor = useOpenRemindersEditorMutation()
  const { openManage } = useReminderDialogs()
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
      <Calendar className="size-6 text-dim" />
      <p className="text-sm font-semibold">{NOTHING_UPCOMING_TEXT}</p>
      <p className="max-w-[300px] text-xs text-pretty text-muted-foreground">
        到 reminders 網頁新增待辦或活動並下載，再到設定的「自訂清單」選擇那個檔案。也可能是待辦的開始日或結束日不在這 7 天內。
      </p>
      <div className="mt-1 flex gap-2">
        <OpenEditorButton editor={editor} />
        <Button variant="outline" size="sm" onClick={openManage}>
          到設定
        </Button>
      </div>
      <OpenEditorError editor={editor} />
    </div>
  )
}

function Upcoming({ check, state, today }: { check: CheckResult; state: State; today: string }) {
  if (hasNothingUpcoming(check)) return <NothingUpcoming />
  return (
    <>
      <TodayTasks check={check} state={state} today={today} />
      <Activities check={check} today={today} />
      <LaterTasks check={check} today={today} />
    </>
  )
}

function ListProblem({ text, link }: { text: string; link: string }) {
  return (
    <ReminderNotice className="items-start">
      <TriangleAlert className="mt-px size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 text-pretty">{text}</span>
      <SettingsLink>{link}</SettingsLink>
    </ReminderNotice>
  )
}

function UpcomingContent() {
  const state = useRemindersStateQuery()
  const overview = useRemindersOverviewQuery()

  function retry() {
    void overview.refetch()
  }

  if (state.data && isFileMissing(state.data)) return <ListProblem text={MISSING_FILE_TEXT} link="到設定重新選擇" />
  if (state.data?.hasFile === false) return <NothingUpcoming />
  if (!state.data || !overview.data) {
    if (overview.isError) return <LoadError subject="提醒設定" error={overview.error} onRetry={retry} isRetrying={overview.isFetching} />
    return <p className="text-sm text-muted-foreground">讀取提醒設定中…</p>
  }

  const { check } = overview.data
  return (
    <>
      {overview.isRefetchError && <StaleHint subject="提醒設定" isFetching={overview.isFetching} onRetry={retry} />}
      {check.ok ? (
        <Upcoming check={check} state={state.data} today={dayOf(overview.dataUpdatedAt)} />
      ) : (
        <ListProblem text="清單有問題，launcher 不會發送。" link="到設定" />
      )}
    </>
  )
}

export function UpcomingDialog() {
  const visit = useAtomValue(upcomingVisitAtom)
  const { openManage } = useReminderDialogs()
  return (
    <FullPageDialog
      id={UPCOMING_DIALOG_ID}
      title="近期提醒"
      onClose={() => keepFocusOn(REMINDER_CARD_ID)}
      action={
        <Button variant="outline" size="sm" onClick={openManage}>
          <SlidersVertical />
          設定
        </Button>
      }
    >
      <div className="flex flex-col gap-4 px-4 pt-3 pb-4">{visit > 0 && <UpcomingContent key={visit} />}</div>
    </FullPageDialog>
  )
}
