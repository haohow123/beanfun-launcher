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
  type Activities,
  activities,
  dayLabel,
  dayOf,
  hasNothingUpcoming,
  isFileMissing,
  laterTasks,
  MISSING_FILE_TEXT,
  NOTHING_UPCOMING_TEXT,
  type OngoingTone,
  progressText,
  taskProgress,
  type UpcomingDay,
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

const TAG = "-my-px inline-block rounded-full border px-1.5 font-sans leading-[18px]"
const TODAY_TAG = cn(TAG, "border-info/40 bg-info/15 text-info")
const LEFT_TONES: Readonly<Record<OngoingTone, string>> = {
  info: TODAY_TAG,
  warning: cn(TAG, "border-warning/40 bg-warning/15 text-warning"),
  strong: "",
  dim: "font-normal text-dim",
}
const DATE_OR_TIME = /(\d+\/\d+（.）|\d\d:\d\d)/

function Unbroken({ text }: { text: string }) {
  return text.split(DATE_OR_TIME).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  )
}

function ActivityText({ name, text, note, isDim }: { name: string; text: string; note: string; isDim: boolean }) {
  return (
    <dd className="col-start-2 flex flex-wrap items-baseline gap-x-2 text-sm leading-5">
      <span className="min-w-0 font-medium break-words">{name}</span>
      {(text || note) && (
        <span className={cn("min-w-0 text-pretty break-words", isDim && "text-dim")}>
          <Unbroken text={text} />
          {text && note && "；"}
          {note}
        </span>
      )}
    </dd>
  )
}

function Ongoing({ ongoing, soonestEnd }: Pick<Activities, "ongoing" | "soonestEnd">) {
  const [expanded, setExpanded] = useState(false)
  const titleId = useId()
  const listId = useId()
  const hasUnlisted = ongoing.some(({ isListed }) => !isListed)
  const shown = expanded ? ongoing : ongoing.filter(({ isListed }) => isListed)
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className={SECTION_HEADING}>
          進行中的活動
        </h2>
        {hasUnlisted && (
          <Button variant="outline" size="xs" aria-expanded={expanded} aria-controls={listId} aria-describedby={titleId} onClick={() => setExpanded(!expanded)}>
            {expanded ? "只看 7 天內" : `看全部 ${ongoing.length} 個`}
          </Button>
        )}
      </div>
      {shown.length > 0 ? (
        <dl id={listId} className="panel flex flex-col gap-1.5 py-1.5">
          {shown.map(({ name, left, tone, period, note }, index) => (
            <div key={`${index} ${name}`} className={DAY_ROW}>
              <dt className={DAY_LABEL}>
                <span className={LEFT_TONES[tone]}>{left}</span>
              </dt>
              <ActivityText name={name} text={period} note={note} isDim />
            </div>
          ))}
        </dl>
      ) : (
        <p id={listId} className="px-3 text-sm text-dim">
          {ongoing.length > 0 ? (
            <>
              {ongoing.length} 個活動進行中，最快 <Unbroken text={dayLabel(soonestEnd)} />
              結束
            </>
          ) : (
            "現在沒有進行中的活動"
          )}
        </p>
      )}
    </section>
  )
}

function UpcomingDays({ days, today }: { days: UpcomingDay[]; today: string }) {
  return days.map(({ day, label, activities: rows }) => (
    <div key={day} className={DAY_ROW}>
      <dt className={DAY_LABEL}>{day === today ? <span className={TODAY_TAG}>{label}</span> : label}</dt>
      {rows.map(({ name, text, note }, index) => (
        <ActivityText key={`${index} ${name}`} name={name} text={text} note={note} isDim={day !== today} />
      ))}
    </div>
  ))
}

function ComingUp({ within, beyond, today }: Pick<Activities, "within" | "beyond"> & { today: string }) {
  const [expanded, setExpanded] = useState(false)
  const titleId = useId()
  const listId = useId()
  const showsAll = expanded && beyond.length > 0
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className={SECTION_HEADING}>
          {showsAll ? "接下來的活動" : "接下來兩週"}
        </h2>
        {beyond.length > 0 && (
          <Button variant="outline" size="xs" aria-expanded={showsAll} aria-controls={listId} aria-describedby={titleId} onClick={() => setExpanded(!showsAll)}>
            {showsAll ? "只看兩週" : "看全部"}
          </Button>
        )}
      </div>
      <div id={listId} className="flex flex-col gap-1.5">
        {within.length > 0 ? (
          <dl className="panel flex flex-col gap-1.5 py-1.5">
            <UpcomingDays days={within} today={today} />
          </dl>
        ) : (
          <p className="px-3 text-sm text-dim">兩週內沒有要開始的活動</p>
        )}
        {showsAll && (
          <>
            <h3 className="px-3 pt-1.5 text-xs text-dim">兩週之後</h3>
            <dl className="panel flex flex-col gap-1.5 py-1.5">
              <UpcomingDays days={beyond} today={today} />
            </dl>
          </>
        )}
      </div>
    </section>
  )
}

function ActivitySections({ check, today }: { check: CheckResult; today: string }) {
  const { ongoing, soonestEnd, within, beyond } = activities(check, today)
  if (ongoing.length + within.length + beyond.length === 0) return null
  return (
    <>
      <Ongoing ongoing={ongoing} soonestEnd={soonestEnd} />
      <ComingUp within={within} beyond={beyond} today={today} />
    </>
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
      <ActivitySections check={check} today={today} />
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
    if (overview.errorUpdateCount > 0) return <LoadError subject="提醒設定" error={overview.error} onRetry={retry} isRetrying={overview.isFetching} />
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
