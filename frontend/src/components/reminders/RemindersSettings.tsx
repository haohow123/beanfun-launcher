import { useQueryClient } from "@tanstack/react-query"
import { Dialogs } from "@wailsio/runtime"
import { ChevronRight, TriangleAlert } from "lucide-react"
import { useState } from "react"

import { type Overview, type State } from "@bindings/reminders"
import { LoadError } from "@/components/LoadError"
import { OpenEditorButton, OpenEditorError, OpenEditorLink } from "@/components/reminders/OpenEditor"
import { type Preset, PresetOutcome, UpdatePresetButton, UsePresetButton } from "@/components/reminders/Preset"
import { ReminderNotice, ReminderProblems } from "@/components/reminders/ReminderNotice"
import { headingClass, SendingSection } from "@/components/reminders/SendingSection"
import { useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { SettingsSection } from "@/components/settings/SettingsSection"
import { StaleHint } from "@/components/StaleHint"
import { Button } from "@/components/ui/button"
import { friendlyError, isDialogCancelled } from "@/lib/errors"
import { fileSummary, isFileMissing, listName, MISSING_FILE_TEXT, remindersValue } from "@/lib/reminders"
import {
  noteRemindersDialogCancelled,
  refreshOnOpen,
  useChooseRemindersMutation,
  useOpenRemindersEditorMutation,
  useRemindersOverviewQuery,
  useRemindersStateQuery,
  useSendTestReminderMutation,
  useUsePresetMutation,
} from "@/queries/reminders"

function useChooseFile(onChosen: () => void) {
  const choose = useChooseRemindersMutation()
  const [isPicking, setIsPicking] = useState(false)
  const [pickError, setPickError] = useState<unknown>()

  async function pick() {
    if (isPicking || choose.isPending) return
    setIsPicking(true)
    setPickError(undefined)
    try {
      const path = await Dialogs.OpenFile({
        Title: "選擇 reminders.json",
        CanChooseFiles: true,
        CanChooseDirectories: false,
        AllowsMultipleSelection: false,
        Filters: [{ DisplayName: "reminders 設定檔 (*.json)", Pattern: "*.json" }],
      })
      if (!path) {
        noteRemindersDialogCancelled("empty path")
        return
      }
      onChosen()
      choose.mutate(path)
    } catch (err) {
      if (isDialogCancelled(err)) noteRemindersDialogCancelled(err instanceof Error ? err.message : String(err))
      else setPickError(err)
    } finally {
      setIsPicking(false)
    }
  }

  return {
    pick,
    reset: () => {
      choose.reset()
      setPickError(undefined)
    },
    isBusy: isPicking || choose.isPending,
    isChecking: choose.isPending,
    isApplied: !choose.isPending && choose.data?.check.ok === true,
    isWebhookTaken: !choose.isPending && choose.data?.webhookTaken === true,
    refused: !choose.isPending && choose.data?.check.ok === false ? choose.data.check.errors : undefined,
    error: pickError ?? (choose.isPending ? undefined : choose.error),
  }
}

type ChooseFile = ReturnType<typeof useChooseFile>
type Editor = ReturnType<typeof useOpenRemindersEditorMutation>

function ChooseError({ error }: { error: unknown }) {
  if (!error) return null
  return (
    <p role="alert" className="text-xs text-destructive">
      檢查沒有完成：{friendlyError(error)}
    </p>
  )
}

interface FileProps {
  file: ChooseFile
  editor: Editor
  preset: Preset
  onUsePreset: () => void
}

function NoFile({ isMissing, file, editor, preset, onUsePreset }: FileProps & { isMissing: boolean }) {
  const isBusy = file.isBusy || preset.isPending
  return (
    <>
      {isMissing && (
        <ReminderNotice>
          <TriangleAlert className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 text-pretty">{MISSING_FILE_TEXT}</span>
        </ReminderNotice>
      )}
      <p className="text-xs text-pretty text-muted-foreground">
        按「使用預設清單」就能看接下來 7 天。要收到通知，再到下面的「提醒」選擇發送方式。要自己改內容，到 reminders 網頁設定並下載，再選擇那個檔案。
      </p>
      <div className="flex flex-wrap gap-2">
        <UsePresetButton preset={preset} disabled={isBusy} onUse={onUsePreset} />
        <Button variant="outline" size="sm" focusableWhenDisabled disabled={isBusy} className="data-disabled:opacity-50" onClick={file.pick}>
          {file.isChecking ? "檢查中…" : "選擇設定檔…"}
        </Button>
        <OpenEditorButton editor={editor} />
      </div>
      <OpenEditorError editor={editor} />
      <ChooseError error={file.error} />
      {file.refused && (
        <ReminderProblems title={`這個檔案有 ${file.refused.length} 個問題，沒有套用`} errors={file.refused}>
          到網頁修正後重新下載，再選一次。
          <OpenEditorLink editor={editor} />
        </ReminderProblems>
      )}
      <PresetOutcome preset={preset} hasFile={false} />
    </>
  )
}

function CurrentFile({ state, overview, file, editor, preset, onUsePreset }: FileProps & { state: State; overview: Overview | undefined }) {
  const isBusy = file.isBusy || preset.isPending
  const check = overview?.check
  return (
    <>
      <div className="flex flex-col">
        <span className="text-sm break-words">{listName(state)}</span>
        <span className="text-xs text-pretty text-muted-foreground">
          {fileSummary(state, check).map((part, index, parts) => (
            <span key={part} className="inline-block">
              {part}
              {index < parts.length - 1 && "・"}
            </span>
          ))}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <UpdatePresetButton state={state} preset={preset} disabled={isBusy} onUse={onUsePreset} />
        <Button variant="outline" size="sm" focusableWhenDisabled disabled={isBusy} className="data-disabled:opacity-50" onClick={file.pick}>
          {file.isChecking ? "檢查中…" : "重新選擇…"}
        </Button>
        <OpenEditorButton editor={editor} />
      </div>
      <OpenEditorError editor={editor} />
      <ChooseError error={file.error} />
      {check?.ok === false && check.errors.length > 0 && (
        <ReminderProblems title={`目前的設定檔有 ${check.errors.length} 個問題，launcher 不會發送`} errors={check.errors}>
          到網頁修正後重新下載，再選一次。
          <OpenEditorLink editor={editor} />
        </ReminderProblems>
      )}
      {file.refused && (
        <ReminderProblems title={`新選的檔案有 ${file.refused.length} 個問題，沒有套用`} errors={file.refused}>
          目前仍使用上面這份設定。到網頁修正後重新下載，再選一次。
          <OpenEditorLink editor={editor} />
        </ReminderProblems>
      )}
      <PresetOutcome preset={preset} hasFile />
      <p className="text-xs text-pretty text-muted-foreground">要改提醒或活動，到 reminders 網頁修改並下載，再回來重新選擇才會生效。</p>
    </>
  )
}

function RemindersContent() {
  const state = useRemindersStateQuery()
  const overview = useRemindersOverviewQuery()
  const test = useSendTestReminderMutation()
  const preset = useUsePresetMutation()
  const file = useChooseFile(() => {
    test.reset()
    preset.reset()
  })
  const editor = useOpenRemindersEditorMutation()
  const { openUpcoming } = useReminderDialogs()

  function applyPreset() {
    test.reset()
    file.reset()
    preset.mutate()
  }

  function retry() {
    void overview.refetch()
  }

  if (!state.data) {
    if (state.isError) {
      return <LoadError subject="提醒設定" error={state.error} onRetry={() => void state.refetch()} isRetrying={state.isFetching} />
    }
    return <p className="text-sm text-muted-foreground">讀取提醒設定中…</p>
  }

  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className={headingClass}>設定檔</h3>
        {overview.isRefetchError && <StaleHint subject="提醒設定" isFetching={overview.isFetching} onRetry={retry} />}
        {state.data.hasFile ? (
          <CurrentFile state={state.data} overview={overview.data} file={file} editor={editor} preset={preset} onUsePreset={applyPreset} />
        ) : (
          <NoFile isMissing={isFileMissing(state.data)} file={file} editor={editor} preset={preset} onUsePreset={applyPreset} />
        )}
        {overview.isLoadingError && <LoadError size="sm" subject="提醒設定" error={overview.error} onRetry={retry} isRetrying={overview.isFetching} />}
        <p aria-live="polite" className="text-xs text-success">
          {file.isWebhookTaken ? "檔案裡的 webhook 已填入 Discord 設定" : ""}
        </p>
        <span className="sr-only" aria-live="polite">
          {file.isApplied ? "已套用新的設定檔" : ""}
          {preset.isSuccess && preset.data.ok ? "已套用最新的預設清單" : ""}
        </span>
      </section>
      {state.data.hasFile && (
        <button
          type="button"
          onClick={openUpcoming}
          className="-mx-4 -mb-3 flex items-center gap-2 border-t px-4 py-3.5 text-left text-sm font-medium outline-highlight -outline-offset-2 hover:bg-hover focus-visible:outline-2"
        >
          <span className="flex-1">接下來 7 天</span>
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
      title="遊戲重置提醒"
      value={remindersValue(state.data, overview.data, state.isError || overview.isError)}
      onOpen={() => refreshOnOpen(qc)}
    >
      <p className="text-xs text-muted-foreground">每天整理待辦，活動到點提醒你</p>
      <RemindersContent />
    </SettingsSection>
  )
}
