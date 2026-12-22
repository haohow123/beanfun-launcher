import { useAtomValue } from "jotai"
import { Calendar, SlidersVertical, TriangleAlert } from "lucide-react"
import { type ReactNode, useId, useState } from "react"

import {
  Channel,
  PreviewKind,
  type CheckResult,
  type Event as ReminderEvent,
  type EventDate,
  type PreviewEntry,
  TaskOwner,
  type Tasks,
} from "@bindings/reminders"
import { FullPageDialog } from "@/components/FullPageDialog"
import { LoadError } from "@/components/LoadError"
import { REMINDER_CARD_ID } from "@/components/reminders/ReminderCard"
import { OpenEditorButton, OpenEditorError } from "@/components/reminders/OpenEditor"
import { LOCKED_TASKS_TEXT, ReminderNotice, STALE_TASKS_TEXT, TASKS_SEND_TEXT } from "@/components/reminders/ReminderNotice"
import { UPCOMING_DIALOG_ID, useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { StaleHint } from "@/components/StaleHint"
import { Button } from "@/components/ui/button"
import { channelName, dayLabel, dayOf, dayTag, groupByDay, isEmptyWeek, isFileMissing, MISSING_FILE_TEXT, pollName } from "@/lib/reminders"
import { cn } from "@/lib/utils"
import { useOpenRemindersEditorMutation, useRemindersOverviewQuery, useRemindersStateQuery } from "@/queries/reminders"
import { upcomingVisitAtom } from "@/state/reminders"

const DATES_SHOWN = 3

function StripLink({ children }: { children: ReactNode }) {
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
          每次 <span className="font-display tabular-nums">{event.time}</span> 發送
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
        {tag && <span className="rounded-full bg-highlight px-1.5 leading-[18px] text-on-highlight">{tag}</span>}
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
      <p className="text-sm font-semibold">接下來 7 天沒有會發的提醒</p>
      <p className="max-w-[300px] text-xs text-pretty text-muted-foreground">
        到 reminders 網頁新增提醒或活動、下載設定檔後，在設定裡重新選擇檔案。也可能是提醒的開始日或結束日不在這 7 天內。
      </p>
      <div className="mt-1 flex gap-2">
        <OpenEditorButton editor={editor} />
        <Button variant="outline" size="sm" onClick={openManage}>
          到設定選擇檔案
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
  const isDiscord = check.channel === Channel.ChannelDiscord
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
          <div className="flex flex-col gap-1.5">
            <h2 id={itemsId} className="text-xs font-semibold text-muted-foreground">
              提醒
            </h2>
            <p className="text-xs text-pretty text-muted-foreground">
              {isDiscord
                ? "待辦每天 00:00 合成一則投票發出，做完一項勾一項；今天的待辦整天都會列著。通知在自己的時間發。"
                : "待辦每天 00:00 合成一則通知；今天的待辦整天都會列著。通知在自己的時間發。"}
            </p>
          </div>
          {groupByDay(check.preview).map(({ day, entries }) => (
            <DayBlock key={day} day={day} entries={entries} today={today} />
          ))}
        </section>
      )}
    </>
  )
}

function StripWarning({ text, link }: { text: string; link: string }) {
  return (
    <ReminderNotice>
      <TriangleAlert className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">{text}</span>
      <StripLink>{link}</StripLink>
    </ReminderNotice>
  )
}

function StatusStrip({ enabled, tasks, channel }: { enabled: boolean; tasks: Tasks; channel: Channel }) {
  const isScheduled = tasks.owner === TaskOwner.TasksLauncher
  if (tasks.owner === TaskOwner.TasksOther) return <StripWarning text={tasks.locked ? LOCKED_TASKS_TEXT : TASKS_SEND_TEXT} link="到設定處理" />
  if (isScheduled && tasks.stale) return <StripWarning text={STALE_TASKS_TEXT} link="到設定重新安裝" />
  if (!enabled && !isScheduled) return <StripWarning text="提醒已關閉，下面的時間都不會發送。" link="到設定開啟" />
  return (
    <div className="flex items-center gap-2 rounded-md bg-slot px-3 py-2 text-xs text-muted-foreground">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />
      <span className="min-w-0 flex-1">
        {channelName(channel)}・{isScheduled ? "Windows 排程" : "跟著 launcher"}
      </span>
      <StripLink>變更</StripLink>
    </div>
  )
}

function SendingNote({ tasks, channel }: { tasks: Tasks; channel: Channel }) {
  if (tasks.owner === TaskOwner.TasksOther) return null
  const text =
    tasks.owner === TaskOwner.TasksLauncher
      ? `Windows 排程：登入 Windows 時就會發，不用開 launcher。電腦關機、睡眠或沒登入時錯過的提醒不會補發，只有當天 00:00 的提醒和${pollName(channel)}之後會補發一次。時間依這台電腦的時鐘。`
      : `跟著 launcher：launcher 開著時才會發，關掉的這段時間不會發。錯過的提醒之後不會補發，只有當天 00:00 的提醒和${pollName(channel)}會在 launcher 開啟後補發一次。時間依這台電腦的時鐘。`
  return <p className="text-xs text-pretty text-muted-foreground">{text}</p>
}

function UpcomingContent() {
  const state = useRemindersStateQuery()
  const overview = useRemindersOverviewQuery()

  function retry() {
    void overview.refetch()
  }

  if (state.data && isFileMissing(state.data)) return <StripWarning text={MISSING_FILE_TEXT} link="到設定重新選擇" />
  if (state.data?.hasFile === false) return <EmptyWeek />
  if (!overview.data) {
    if (overview.isError) return <LoadError subject="提醒設定" error={overview.error} onRetry={retry} isRetrying={overview.isFetching} />
    return <p className="text-sm text-muted-foreground">讀取提醒設定中…</p>
  }

  const { check, tasks } = overview.data
  return (
    <>
      {overview.isRefetchError && <StaleHint subject="提醒設定" isFetching={overview.isFetching} onRetry={retry} />}
      {check.ok ? (
        <>
          <StatusStrip enabled={state.data?.enabled ?? false} tasks={tasks} channel={check.channel} />
          <Week check={check} today={dayOf(overview.dataUpdatedAt)} />
          <SendingNote tasks={tasks} channel={check.channel} />
        </>
      ) : (
        <ReminderNotice>
          <TriangleAlert className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">設定檔有問題，launcher 不會發送。</span>
          <StripLink>到設定重新選擇</StripLink>
        </ReminderNotice>
      )}
    </>
  )
}

export function keepFocusOnCard() {
  if (document.activeElement === document.body) document.getElementById(REMINDER_CARD_ID)?.focus()
}

export function UpcomingDialog() {
  const visit = useAtomValue(upcomingVisitAtom)
  const { openManage } = useReminderDialogs()
  return (
    <FullPageDialog
      id={UPCOMING_DIALOG_ID}
      title="接下來 7 天"
      onClose={keepFocusOnCard}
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
