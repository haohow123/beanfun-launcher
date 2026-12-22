import { useQueryClient } from "@tanstack/react-query"
import { Dialogs } from "@wailsio/runtime"
import { ChevronRight, TriangleAlert } from "lucide-react"
import { useId, useState } from "react"

import { Channel, type CheckResult, type Overview, type State, TaskOwner } from "@bindings/reminders"
import { LoadError } from "@/components/LoadError"
import { OpenEditorButton, OpenEditorError, OpenEditorLink } from "@/components/reminders/OpenEditor"
import { type Preset, PresetOutcome, UpdatePresetButton, UsePresetButton } from "@/components/reminders/Preset"
import { ReminderNotice, ReminderProblems } from "@/components/reminders/ReminderNotice"
import { FromElsewhere, MethodSection } from "@/components/reminders/TasksSection"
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
  useUsePresetMutation,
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
    reset: () => {
      choose.reset()
      setPickError(undefined)
    },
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
        按「使用預設清單」就能看接下來 7 天。要收到提醒，再打開下面的「發送提醒」。想發到 Discord 或自己改內容，到 reminders
        網頁設定並下載，再選擇那個檔案。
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
        <span className="text-sm break-words">{state.preset ? "預設清單" : state.fileName || "reminders.json"}</span>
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
      <p className="text-xs text-pretty text-muted-foreground">
        {check?.channel === Channel.ChannelWindows
          ? "想發到 Discord 或自己改內容，到 reminders 網頁設定並下載，再回來重新選擇。之後更新行事曆，Discord 設定會保留。"
          : "要改提醒或活動，到 reminders 網頁修改並下載，再回來重新選擇才會生效。"}
      </p>
      {check?.channel === Channel.ChannelDiscord && (
        <p className="flex items-start gap-1 text-xs text-warning">
          <TriangleAlert className="mt-px size-3.5 shrink-0" />
          檔案裡有 webhook 網址，不要傳給別人。
        </p>
      )}
    </>
  )
}

function switchHint(isOn: boolean, state: State, overview: Overview | undefined): string {
  if (!state.hasFile && !state.enabled) return "先使用預設清單或選擇設定檔。"
  if (state.scheduled && !overview) return "還沒讀到 Windows 排程的狀態。"
  if (state.enabled && isFileMissing(state)) return "重新選擇設定檔後才會發送。"
  if (!isOn && overview?.tasks.owner === TaskOwner.TasksOther) return "launcher 不會發。電腦上別的提醒排程照樣會發。"
  if (!isOn) return "不會發任何提醒，接下來 7 天照樣看得到。"
  return ""
}

function SendingSection({ state, overview, test }: { state: State; overview: Overview | undefined; test: TestMutation }) {
  const setEnabled = useSetRemindersEnabledMutation()
  const { openTasks } = useReminderDialogs()
  const switchId = useId()
  const hintId = useId()
  const tasks = overview?.tasks
  const isScheduled = tasks?.owner === TaskOwner.TasksLauncher || (!overview && state.scheduled)
  const wanted = setEnabled.isPending ? setEnabled.variables : state.enabled
  const isOn = isScheduled || wanted
  const canSwitch = tasks?.owner === TaskOwner.TasksLauncher || ((state.hasFile || state.enabled) && !(state.scheduled && !overview))
  const hint = switchHint(isOn, state, overview)

  function toggle(on: boolean) {
    if (!on && tasks?.owner === TaskOwner.TasksLauncher) {
      openTasks(tasks.locked ? "admin" : "stop")
      return
    }
    setEnabled.mutate(on)
  }

  return (
    <section className="flex flex-col gap-3 border-t pt-3">
      <h3 className={headingClass}>發送</h3>
      <div className="relative flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <label htmlFor={switchId} className={cn("text-sm font-medium after:absolute after:inset-0", canSwitch && "cursor-pointer")}>
            發送提醒
          </label>
          {hint && (
            <span id={hintId} className="text-xs text-pretty text-muted-foreground">
              {hint}
            </span>
          )}
        </div>
        <input
          id={switchId}
          type="checkbox"
          role="switch"
          aria-describedby={hint ? hintId : undefined}
          checked={isOn}
          aria-checked={isOn}
          disabled={!canSwitch}
          onChange={(event) => toggle(event.target.checked)}
          className="switch disabled:opacity-50"
        />
      </div>
      {setEnabled.isError && (
        <p role="alert" className="text-xs text-destructive">
          {friendlyError(setEnabled.error)}
        </p>
      )}
      {tasks?.owner === TaskOwner.TasksOther && <FromElsewhere tasks={tasks} />}
      <MethodSection overview={overview} hasFile={state.hasFile} isOn={isOn} />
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
  if (!state.hasFile) return "先使用預設清單或選擇設定檔"
  if (!check) return ""
  if (!check.ok) return "設定檔沒有問題後才能測試"
  if (check.channel === Channel.ChannelWindows) return "在這台電腦跳 Windows 通知"
  if (!isOn) return "開啟「發送提醒」後才能測試"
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
          className="data-disabled:opacity-50"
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
