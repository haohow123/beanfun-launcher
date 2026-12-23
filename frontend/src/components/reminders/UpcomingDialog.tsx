import { useAtomValue } from "jotai"
import { Calendar, SlidersVertical, TriangleAlert } from "lucide-react"
import { type ReactNode, useId, useState } from "react"

import { PreviewKind, type CheckResult, type Event as ReminderEvent, type EventDate, type PreviewEntry } from "@bindings/reminders"
import { FullPageDialog } from "@/components/FullPageDialog"
import { LoadError } from "@/components/LoadError"
import { OpenEditorButton, OpenEditorError } from "@/components/reminders/OpenEditor"
import { ReminderNotice } from "@/components/reminders/ReminderNotice"
import { keepFocusOn, REMINDER_CARD_ID, UPCOMING_DIALOG_ID, useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { StaleHint } from "@/components/StaleHint"
import { Button } from "@/components/ui/button"
import { dayLabel, dayOf, dayTag, groupByDay, isEmptyWeek, isFileMissing, MISSING_FILE_TEXT } from "@/lib/reminders"
import { cn } from "@/lib/utils"
import { useOpenRemindersEditorMutation, useRemindersOverviewQuery, useRemindersStateQuery } from "@/queries/reminders"
import { upcomingVisitAtom } from "@/state/reminders"

const DATES_SHOWN = 3

function SettingsLink({ children }: { children: ReactNode }) {
  const { openManage } = useReminderDialogs()
  return (
    <Button variant="link" size="xs" className="-my-1 h-6 rounded-sm px-0 text-inherit underline" onClick={openManage}>
      {children}
    </Button>
  )
}

function EventDates({ dates, today, highlightFirst }: { dates: EventDate[]; today: string; highlightFirst: boolean }) {
  return (
    <dl className="flex flex-col gap-1.5">
      {dates.map(({ date, note }, index) => (
        <div
          key={date}
          className={cn("grid grid-cols-[128px_minmax(0,1fr)] items-baseline gap-2", highlightFirst && index === 0 ? "text-foreground" : "text-dim")}
        >
          <dt className="font-display text-xs font-semibold tabular-nums">{[dayTag(date, today), dayLabel(date)].filter(Boolean).join(" ")}</dt>
          <dd className="min-h-5 text-sm break-words">{note}</dd>
        </div>
      ))}
    </dl>
  )
}

function EventPanel({ event, today }: { event: ReminderEvent; today: string }) {
  const [expanded, setExpanded] = useState(false)
  const moreId = useId()
  const more = event.dates.slice(DATES_SHOWN)
  return (
    <li className="panel flex flex-col p-3">
      <div className="mb-2 flex items-baseline gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-semibold break-words">{event.name}</h3>
        <span className="shrink-0 text-xs text-muted-foreground">
          每次 <span className="font-display tabular-nums">{event.time}</span>
        </span>
      </div>
      <EventDates dates={event.dates.slice(0, DATES_SHOWN)} today={today} highlightFirst />
      {more.length > 0 && (
        <>
          <div id={moreId} className="collapsible" inert={!expanded}>
            <div>
              <div className="pt-1.5">
                <EventDates dates={more} today={today} highlightFirst={false} />
              </div>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 -ml-2 self-start px-2"
            aria-expanded={expanded}
            aria-controls={moreId}
            onClick={() => setExpanded((open) => !open)}
          >
            {expanded ? "收起" : `再顯示 ${more.length} 個日期`}
          </Button>
        </>
      )}
    </li>
  )
}

function DayBlock({ day, entries, today }: { day: string; entries: PreviewEntry[]; today: string }) {
  const tag = dayTag(day, today)
  return (
    <div className="flex flex-col gap-1">
      <h3 className="flex items-baseline gap-1.5 text-xs font-semibold">
        {tag && <span className="rounded-full border border-info/40 bg-info/15 px-1.5 leading-[18px] text-info">{tag}</span>}
        <span className="font-display tabular-nums">{dayLabel(day)}</span>
      </h3>
      {entries.map((entry) => (
        <div key={`${entry.kind} ${entry.time}`} className="grid grid-cols-[48px_minmax(0,1fr)] gap-2 border-b py-1.5 text-sm">
          {entry.kind === PreviewKind.PreviewTasks ? (
            <span className="text-dim">待辦</span>
          ) : (
            <span className="font-display text-dim tabular-nums">{entry.time}</span>
          )}
          <ol className="flex list-decimal flex-col gap-0.5 pl-5">
            {entry.names.map((name) => (
              <li key={name} className="break-words">
                {name}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  )
}

function EmptyWeek() {
  const editor = useOpenRemindersEditorMutation()
  const { openManage } = useReminderDialogs()
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
      <Calendar className="size-6 text-dim" />
      <p className="text-sm font-semibold">接下來 7 天沒有提醒</p>
      <p className="max-w-[300px] text-xs text-pretty text-muted-foreground">
        到 reminders 網頁新增提醒或活動並下載，再到設定的「自訂清單」選擇那個檔案。也可能是提醒的開始日或結束日不在這 7 天內。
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

function Week({ check, today }: { check: CheckResult; today: string }) {
  const eventsId = useId()
  const itemsId = useId()
  if (isEmptyWeek(check)) return <EmptyWeek />
  return (
    <>
      {check.events.length > 0 && (
        <section aria-labelledby={eventsId} className="flex flex-col gap-2">
          <h2 id={eventsId} className="text-xs font-semibold text-muted-foreground">
            活動
          </h2>
          <ul className="flex flex-col gap-2">
            {check.events.map((event, index) => (
              <EventPanel key={`${index} ${event.name}`} event={event} today={today} />
            ))}
          </ul>
        </section>
      )}
      {check.preview.length > 0 && (
        <section aria-labelledby={itemsId} className="flex flex-col gap-3">
          <h2 id={itemsId} className="text-xs font-semibold text-muted-foreground">
            提醒
          </h2>
          {groupByDay(check.preview).map(({ day, entries }) => (
            <DayBlock key={day} day={day} entries={entries} today={today} />
          ))}
        </section>
      )}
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
  if (state.data?.hasFile === false) return <EmptyWeek />
  if (!state.data || !overview.data) {
    if (overview.isError) return <LoadError subject="提醒設定" error={overview.error} onRetry={retry} isRetrying={overview.isFetching} />
    return <p className="text-sm text-muted-foreground">讀取提醒設定中…</p>
  }

  const { check } = overview.data
  return (
    <>
      {overview.isRefetchError && <StaleHint subject="提醒設定" isFetching={overview.isFetching} onRetry={retry} />}
      {check.ok ? <Week check={check} today={dayOf(overview.dataUpdatedAt)} /> : <ListProblem text="清單有問題，launcher 不會發送。" link="到設定" />}
    </>
  )
}

export function UpcomingDialog() {
  const visit = useAtomValue(upcomingVisitAtom)
  const { openManage } = useReminderDialogs()
  return (
    <FullPageDialog
      id={UPCOMING_DIALOG_ID}
      title="接下來 7 天"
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
