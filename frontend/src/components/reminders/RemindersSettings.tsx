import { useQueryClient } from "@tanstack/react-query"
import { Dialogs } from "@wailsio/runtime"
import { ChevronRight, TriangleAlert } from "lucide-react"
import { useId, useState } from "react"

import { Channel, type CheckResult, type Overview, type State, TaskOwner } from "@bindings/reminders"
import { LoadError } from "@/components/LoadError"
import { OpenEditorButton, OpenEditorError, OpenEditorLink } from "@/components/reminders/OpenEditor"
import { ReminderNotice, ReminderProblems } from "@/components/reminders/ReminderNotice"
import { TasksSection } from "@/components/reminders/TasksSection"
import { useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { SettingsSection } from "@/components/settings/SettingsSection"
import { StaleHint } from "@/components/StaleHint"
import { Button } from "@/components/ui/button"
import { friendlyError, isDialogCancelled } from "@/lib/errors"
import { fileSummary, isFileMissing, MISSING_FILE_TEXT, remindersValue, testFailureText } from "@/lib/reminders"
import { cn } from "@/lib/utils"
import {
  noteRemindersDialogCancelled,
  refreshOnOpen,
  useChooseRemindersMutation,
  useOpenRemindersEditorMutation,
  useRemindersOverviewQuery,
  useRemindersStateQuery,
  useSendTestReminderMutation,
  useSetRemindersEnabledMutation,
} from "@/queries/reminders"

const headingClass = "text-xs font-semibold text-muted-foreground"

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
    isBusy: isPicking || choose.isPending,
    isChecking: choose.isPending,
    isApplied: !choose.isPending && choose.data?.ok === true,
    refused: !choose.isPending && choose.data?.ok === false ? choose.data.errors : undefined,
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

function NoFile({ isMissing, file, editor }: { isMissing: boolean; file: ChooseFile; editor: Editor }) {
  return (
    <>
      {isMissing && (
        <ReminderNotice>
          <TriangleAlert className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 text-pretty">{MISSING_FILE_TEXT}</span>
        </ReminderNotice>
      )}
      <p className="text-xs text-pretty text-muted-foreground">到 reminders 網頁編輯提醒和活動，下載 reminders.json 後在這裡選擇。</p>
      <div className="flex gap-2">
        <Button size="sm" focusableWhenDisabled disabled={file.isBusy} className="data-disabled:opacity-50" onClick={file.pick}>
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
    </>
  )
}

function CurrentFile({ state, overview, file, editor }: { state: State; overview: Overview | undefined; file: ChooseFile; editor: Editor }) {
  const check = overview?.check
  return (
    <>
      <div className="flex flex-col">
        <span className="text-sm break-words">{state.fileName || "reminders.json"}</span>
        <span className="text-xs text-pretty text-muted-foreground">
          {fileSummary(state, check).map((part, index, parts) => (
            <span key={part} className="inline-block">
              {part}
              {index < parts.length - 1 && "・"}
            </span>
          ))}
        </span>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" focusableWhenDisabled disabled={file.isBusy} className="data-disabled:opacity-50" onClick={file.pick}>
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
      <p className="text-xs text-muted-foreground">要改提醒或活動，到 reminders 網頁修改並下載，再回來重新選擇才會生效。</p>
      {check?.channel === Channel.ChannelDiscord && (
        <p className="flex items-start gap-1 text-xs text-warning">
          <TriangleAlert className="mt-px size-3.5 shrink-0" />
          檔案裡有 webhook 網址，不要傳給別人。
        </p>
      )}
    </>
  )
}

function sendingHint(enabled: boolean, state: State, overview: Overview | undefined): string {
  if (overview?.tasks.owner === TaskOwner.TasksLauncher) return "已安裝到 Windows，由排程發送，launcher 不另外發。"
  if (overview?.tasks.owner === TaskOwner.TasksOther) return "電腦上已經有別的地方裝的提醒排程，launcher 先不發，避免重複。"
  if (state.scheduled && !overview) return "還沒讀到 Windows 排程的狀態。"
  if (enabled && isFileMissing(state)) return "重新選擇設定檔後才會發送。"
  if (enabled) return "launcher 開著時才發，不會建立 Windows 排程。"
  return "已關閉：不會發任何提醒。"
}

function SendingSection({ state, overview, test }: { state: State; overview: Overview | undefined; test: TestMutation }) {
  const setEnabled = useSetRemindersEnabledMutation()
  const switchId = useId()
  const hintId = useId()
  const owner = overview?.tasks.owner
  const isScheduled = owner === TaskOwner.TasksLauncher || (!overview && state.scheduled)
  const wanted = setEnabled.isPending ? setEnabled.variables : state.enabled
  const enabled = wanted && !isScheduled
  const canSwitch = (state.hasFile || state.enabled) && !isScheduled
  return (
    <section className={cn("flex flex-col gap-3 border-t pt-3", !canSwitch && !isScheduled && "opacity-50")}>
      <h3 className={headingClass}>發送方式</h3>
      <div className="relative flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <label htmlFor={switchId} className={cn("text-sm font-medium after:absolute after:inset-0", canSwitch && "cursor-pointer")}>
            跟著 launcher
          </label>
          <span id={hintId} className={cn("text-xs text-pretty", owner === TaskOwner.TasksOther ? "text-warning" : "text-muted-foreground")}>
            {sendingHint(enabled, state, overview)}
          </span>
        </div>
        <input
          id={switchId}
          type="checkbox"
          role="switch"
          aria-describedby={hintId}
          checked={enabled}
          aria-checked={enabled}
          disabled={!canSwitch}
          onChange={(event) => setEnabled.mutate(event.target.checked)}
          className="switch"
        />
      </div>
      {setEnabled.isError && (
        <p role="alert" className="text-xs text-destructive">
          {friendlyError(setEnabled.error)}
        </p>
      )}
      <TasksSection overview={overview} hasFile={state.hasFile} />
      <TestRow state={state} overview={overview} test={test} />
    </section>
  )
}

type TestMutation = ReturnType<typeof useSendTestReminderMutation>

function testOutcome(test: TestMutation): { text: string; className: string } {
  if (test.isPending) return { text: "送出中…最多等 30 秒。", className: "text-muted-foreground" }
  if (test.isError) return { text: friendlyError(test.error), className: "text-destructive" }
  if (!test.data) return { text: "", className: "" }
  if (!test.data.ok) return { text: testFailureText(test.data), className: "text-destructive" }
  if (test.data.channel === Channel.ChannelDiscord) return { text: "已送出。到 Discord 頻道確認有沒有收到。", className: "text-success" }
  return { text: "已送出。右下角應該會跳出通知；沒看到的話，檢查 Windows 的通知設定和專注模式。", className: "text-success" }
}

function testHint(state: State, check: CheckResult | undefined, isOn: boolean): string {
  if (!state.hasFile) return "選擇設定檔後才能測試"
  if (!check) return ""
  if (!check.ok) return "設定檔沒有問題後才能測試"
  if (check.channel === Channel.ChannelWindows) return "在這台電腦跳 Windows 通知"
  if (!isOn) return "開啟「跟著 launcher」後才能測試"
  return "會發到 Discord 頻道，頻道裡的人都看得到"
}

function TestRow({ state, overview, test }: { state: State; overview: Overview | undefined; test: TestMutation }) {
  const isWindows = overview?.check.channel === Channel.ChannelWindows
  const isOn = state.enabled || overview?.tasks.owner === TaskOwner.TasksLauncher
  const isReady = state.hasFile && overview?.check.ok === true && (isWindows || isOn)
  const outcome = testOutcome(test)
  const idleLabel = isWindows ? "跳一則測試通知" : "發送測試訊息"
  return (
    <div className="flex flex-col border-t border-dashed pt-3">
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          focusableWhenDisabled={test.isPending}
          disabled={!isReady || test.isPending}
          className={state.hasFile ? "data-disabled:opacity-50" : "disabled:opacity-100 data-disabled:opacity-100"}
          onClick={() => test.mutate()}
        >
          {test.isPending ? "送出中…" : idleLabel}
        </Button>
        <span className="min-w-0 text-xs text-muted-foreground">{testHint(state, overview?.check, isOn)}</span>
      </div>
      <p aria-live="polite" className={cn("text-xs text-pretty not-empty:mt-2", outcome.className)}>
        {outcome.text}
      </p>
    </div>
  )
}

function RemindersContent() {
  const state = useRemindersStateQuery()
  const overview = useRemindersOverviewQuery()
  const test = useSendTestReminderMutation()
  const file = useChooseFile(() => test.reset())
  const editor = useOpenRemindersEditorMutation()
  const { openUpcoming } = useReminderDialogs()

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
          <CurrentFile state={state.data} overview={overview.data} file={file} editor={editor} />
        ) : (
          <NoFile isMissing={isFileMissing(state.data)} file={file} editor={editor} />
        )}
        {overview.isLoadingError && <LoadError size="sm" subject="提醒設定" error={overview.error} onRetry={retry} isRetrying={overview.isFetching} />}
        <span className="sr-only" aria-live="polite">
          {file.isApplied ? "已套用新的設定檔" : ""}
        </span>
      </section>
      <SendingSection state={state.data} overview={overview.data} test={test} />
      {state.data.hasFile && (
        <button
          type="button"
          onClick={openUpcoming}
          className="-mx-4 -mb-4 flex items-center gap-2 border-t px-4 py-3.5 text-left text-sm font-medium outline-highlight -outline-offset-2 hover:bg-hover focus-visible:outline-2"
        >
          <span className="flex-1">接下來 7 天</span>
          <ChevronRight className="size-4 text-dim" />
        </button>
      )}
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
