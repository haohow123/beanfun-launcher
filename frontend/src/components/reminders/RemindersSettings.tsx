import { useQueryClient } from "@tanstack/react-query"
import { ChevronRight } from "lucide-react"

import { LoadError } from "@/components/LoadError"
import { ListSection } from "@/components/reminders/ListSection"
import { SendingSection } from "@/components/reminders/SendingSection"
import { useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { SettingsSection } from "@/components/settings/SettingsSection"
import { StaleHint } from "@/components/StaleHint"
import { remindersValue } from "@/lib/reminders"
import { refreshOnOpen, useRemindersOverviewQuery, useRemindersStateQuery, useSendTestReminderMutation } from "@/queries/reminders"

function RemindersContent() {
  const state = useRemindersStateQuery()
  const overview = useRemindersOverviewQuery()
  const test = useSendTestReminderMutation()
  const { openUpcoming } = useReminderDialogs()

  function retry() {
    void overview.refetch()
  }

  if (!state.data) {
    if (state.errorUpdateCount > 0) {
      return <LoadError subject="提醒設定" error={state.error} onRetry={() => void state.refetch()} isRetrying={state.isFetching} />
    }
    return <p className="text-sm text-muted-foreground">讀取提醒設定中…</p>
  }

  return (
    <>
      {overview.isRefetchError && <StaleHint subject="提醒設定" isFetching={overview.isFetching} onRetry={retry} />}
      <ListSection state={state.data} overview={overview.data} onChange={test.reset} />
      {!overview.data && overview.errorUpdateCount > 0 && (
        <LoadError size="sm" subject="提醒設定" error={overview.error} onRetry={retry} isRetrying={overview.isFetching} />
      )}
      {state.data.hasFile && (
        <button
          type="button"
          onClick={openUpcoming}
          className="-mx-4 -mb-3 flex items-center gap-2 border-t px-4 py-3.5 text-left text-sm font-medium outline-highlight -outline-offset-2 hover:bg-hover focus-visible:outline-2"
        >
          <span className="flex-1">近期提醒</span>
          <ChevronRight className="size-4 text-dim" />
        </button>
      )}
      <SendingSection state={state.data} overview={overview.data} test={test} />
    </>
  )
}

export function RemindersSettings() {
  const qc = useQueryClient()
  const state = useRemindersStateQuery()
  const overview = useRemindersOverviewQuery()
  return (
    <SettingsSection
      id="reminders"
      title="活動與提醒"
      value={remindersValue(state.data, overview.data, state.isError || overview.isError)}
      onOpen={() => refreshOnOpen(qc)}
    >
      <RemindersContent />
    </SettingsSection>
  )
}
