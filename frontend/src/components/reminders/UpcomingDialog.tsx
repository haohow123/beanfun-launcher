import { useAtomValue } from "jotai"
import { Bell, BellOff, Calendar, SlidersVertical, TriangleAlert } from "lucide-react"
import { type ReactNode, useId, useState } from "react"

import { Channel, PreviewKind, type CheckResult, type Event as ReminderEvent, type EventDate, type PreviewEntry, type State } from "@bindings/reminders"
import { FullPageDialog } from "@/components/FullPageDialog"
import { LoadError } from "@/components/LoadError"
import { OpenEditorButton, OpenEditorError } from "@/components/reminders/OpenEditor"
import { ReminderNotice } from "@/components/reminders/ReminderNotice"
import { keepFocusAfterRender, keepFocusOn, REMINDER_CARD_ID, UPCOMING_DIALOG_ID, useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { StaleHint } from "@/components/StaleHint"
import { Button } from "@/components/ui/button"
import {
  dayLabel,
  dayOf,
  dayTag,
  groupByDay,
  isEmptyWeek,
  isFileMissing,
  isSending,
  MISSING_FILE_TEXT,
  needsWebhook,
  refusedText,
  statusParts,
  updateFailureText,
} from "@/lib/reminders"
import { cn } from "@/lib/utils"
import { useDefaultListMutation, useOpenRemindersEditorMutation, useRemindersOverviewQuery, useRemindersStateQuery, useToday } from "@/queries/reminders"
import { upcomingVisitAtom } from "@/state/reminders"

const DATES_SHOWN = 3

const STRIP_ID = "reminder-status"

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

function Week({ check, channel, isOn, today }: { check: CheckResult; channel: Channel; isOn: boolean; today: string }) {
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
          <div className="flex flex-col gap-1.5">
            <h2 id={itemsId} className="text-xs font-semibold text-muted-foreground">
              提醒
            </h2>
            {isOn && (
              <p className="text-xs text-pretty text-muted-foreground">
                {channel === Channel.ChannelDiscord
                  ? "待辦每天 00:00 合成一則投票發出，做完一項勾一項；今天的待辦整天都會列著。通知在自己的時間發。"
                  : "待辦每天 00:00 合成一則通知；今天的待辦整天都會列著。通知在自己的時間發。"}
              </p>
            )}
          </div>
          {groupByDay(check.preview).map(({ day, entries }) => (
            <DayBlock key={day} day={day} entries={entries} today={today} />
          ))}
        </section>
      )}
    </>
  )
}

function WarningRow({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <TriangleAlert className="mt-px size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 text-pretty">{text}</span>
      {children}
    </div>
  )
}

function StripWarning({ text, link }: { text: string; link: string }) {
  return (
    <ReminderNotice className="flex-col items-stretch">
      <WarningRow text={text}>
        <StripLink>{link}</StripLink>
      </WarningRow>
    </ReminderNotice>
  )
}

function ListWarning({ state }: { state: State }) {
  const today = useToday()
  const retry = useDefaultListMutation()
  const refused = refusedText(state, today)
  if (refused) {
    return (
      <WarningRow text={refused}>
        <StripLink>到設定</StripLink>
      </WarningRow>
    )
  }
  const failure = updateFailureText(state, today)
  if (!failure) return null

  function update() {
    void retry.mutateAsync().then(
      () => keepFocusAfterRender(STRIP_ID),
      () => undefined,
    )
  }

  return (
    <WarningRow text={failure}>
      <Button
        variant="outline"
        size="xs"
        focusableWhenDisabled
        disabled={retry.isPending}
        className="-my-1 shrink-0 text-foreground data-disabled:opacity-50"
        onClick={update}
      >
        {retry.isPending ? "重試中…" : "重試"}
      </Button>
    </WarningRow>
  )
}

function WebhookWarning() {
  return (
    <WarningRow text="還沒填 Discord 的 webhook，現在不會發。">
      <StripLink>到設定</StripLink>
    </WarningRow>
  )
}

function StatusStrip({ state, isOn, hasOtherTasks }: { state: State; isOn: boolean; hasOtherTasks: boolean }) {
  const today = useToday()
  const isBlocked = needsWebhook(state) && !hasOtherTasks
  const hasListWarning = state.refused.length > 0 || state.updateError !== ""
  const Icon = state.channel === Channel.ChannelOff ? BellOff : Bell
  return (
    <div id={STRIP_ID} tabIndex={-1} className="flex flex-col gap-1.5 outline-none">
      {(isBlocked || hasListWarning) && (
        <ReminderNotice className="flex-col items-stretch gap-1.5">
          {isBlocked && <WebhookWarning />}
          {hasListWarning && <ListWarning state={state} />}
        </ReminderNotice>
      )}
      {!isBlocked && (
        <>
          <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            <Icon aria-hidden className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 break-words">{statusParts(state, today, hasOtherTasks).join("・")}</span>
            <StripLink>變更</StripLink>
          </div>
          {isOn && <p className="px-3 text-xs text-pretty text-muted-foreground">launcher 開著時才發；錯過的不補發，只有當天 00:00 的會補一次。</p>}
        </>
      )}
    </div>
  )
}

function UpcomingContent() {
  const state = useRemindersStateQuery()
  const overview = useRemindersOverviewQuery()

  function retry() {
    void overview.refetch()
  }

  if (state.data && isFileMissing(state.data)) return <StripWarning text={MISSING_FILE_TEXT} link="到設定重新選擇" />
  if (state.data?.hasFile === false) return <EmptyWeek />
  if (!state.data || !overview.data) {
    if (overview.isError) return <LoadError subject="提醒設定" error={overview.error} onRetry={retry} isRetrying={overview.isFetching} />
    return <p className="text-sm text-muted-foreground">讀取提醒設定中…</p>
  }

  const { check, tasks } = overview.data
  const hasOtherTasks = tasks.count > 0
  const isOn = isSending(state.data) && !hasOtherTasks
  return (
    <>
      {overview.isRefetchError && <StaleHint subject="提醒設定" isFetching={overview.isFetching} onRetry={retry} />}
      {check.ok ? (
        <>
          <StatusStrip state={state.data} isOn={isOn} hasOtherTasks={hasOtherTasks} />
          <Week check={check} channel={state.data.channel} isOn={isOn} today={dayOf(overview.dataUpdatedAt)} />
        </>
      ) : (
        <ReminderNotice>
          <TriangleAlert className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">清單有問題，launcher 不會發送。</span>
          <StripLink>到設定</StripLink>
        </ReminderNotice>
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
