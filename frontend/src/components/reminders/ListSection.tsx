import { Dialogs } from "@wailsio/runtime"
import { TriangleAlert } from "lucide-react"
import { useId, useState } from "react"

import { ListKind, type Overview, type State } from "@bindings/reminders"
import { OpenEditorButton, OpenEditorError, OpenEditorLink, OpenReleasesLink } from "@/components/reminders/OpenEditor"
import { ReminderNotice, ReminderProblems } from "@/components/reminders/ReminderNotice"
import { headingClass } from "@/components/reminders/SendingSection"
import { UpdateFailure } from "@/components/reminders/UpdateFailure"
import { keepFocusAfterRender } from "@/components/reminders/useReminderDialogs"
import { SegmentedRadio } from "@/components/SegmentedRadio"
import { Button } from "@/components/ui/button"
import { friendlyError, isDialogCancelled, isListRefused } from "@/lib/errors"
import { hasNoList, isFileMissing, listSummary, MISSING_FILE_TEXT, updateFailureText, usesDefaultList } from "@/lib/reminders"
import { useLastSettled } from "@/lib/useLastSettled"
import {
  noteRemindersDialogCancelled,
  useChooseRemindersMutation,
  useCustomListMutation,
  useDefaultListMutation,
  useOpenReleasesMutation,
  useOpenRemindersEditorMutation,
  useStopDefaultListMutation,
  useToday,
} from "@/queries/reminders"

const SECTION_ID = "reminder-list"

const DOWNLOAD_NOTE = "預設清單從 haohow123.github.io 下載，之後每天自動更新，不會送出你的任何資料。"

const KINDS = [
  { value: ListKind.ListDefault, label: "預設清單" },
  { value: ListKind.ListCustom, label: "自訂清單" },
]

function useListActions(state: State, onChange: () => void) {
  const choose = useChooseRemindersMutation()
  const useDefault = useDefaultListMutation()
  const useCustom = useCustomListMutation()
  const stop = useStopDefaultListMutation()
  const downloadFailure = useLastSettled(state.updateError ? undefined : useDefault.error, useDefault.isPending)
  const listBeforeDownload = useLastSettled(state.list, useDefault.isPending)
  const hasSwitchedList = state.list !== listBeforeDownload
  const [isPicking, setIsPicking] = useState(false)
  const [pickError, setPickError] = useState<unknown>()
  const isBusy = isPicking || choose.isPending || useDefault.isPending || useCustom.isPending || stop.isPending

  function begin() {
    onChange()
    setPickError(undefined)
    for (const mutation of [choose, useDefault, useCustom, stop]) mutation.reset()
  }

  function run(mutateAsync: () => Promise<unknown>) {
    if (isBusy) return
    begin()
    void mutateAsync()
      .catch(() => undefined)
      .then(() => keepFocusAfterRender(SECTION_ID))
  }

  async function pick() {
    if (isBusy) return
    setIsPicking(true)
    setPickError(undefined)
    try {
      const path = await Dialogs.OpenFile({
        Title: "選擇 reminders.json",
        CanChooseFiles: true,
        CanChooseDirectories: false,
        AllowsMultipleSelection: false,
        Filters: [{ DisplayName: "reminders 清單 (*.json)", Pattern: "*.json" }],
      })
      if (!path) {
        noteRemindersDialogCancelled("empty path")
        return
      }
      begin()
      choose.mutate(path, { onSettled: () => keepFocusAfterRender(SECTION_ID) })
    } catch (err) {
      if (isDialogCancelled(err)) noteRemindersDialogCancelled(err instanceof Error ? err.message : String(err))
      else setPickError(err)
    } finally {
      setIsPicking(false)
    }
  }

  function switchTo(kind: ListKind) {
    if (kind === ListKind.ListDefault) run(useDefault.mutateAsync)
    else if (state.hasCustom) run(useCustom.mutateAsync)
    else void pick()
  }

  function kindShown(): ListKind {
    if (useDefault.isPending) return ListKind.ListDefault
    if (useCustom.isPending || choose.isPending) return ListKind.ListCustom
    return state.list
  }

  return {
    pick,
    switchTo,
    update: () => run(useDefault.mutateAsync),
    stop: () => run(stop.mutateAsync),
    kindShown: kindShown(),
    isBusy,
    isChecking: choose.isPending,
    isDownloading: useDefault.isPending,
    isApplied: choose.data?.check.ok === true || useDefault.isSuccess,
    isWebhookTaken: choose.data?.webhookTaken === true,
    downloadError: state.updateError || hasSwitchedList ? undefined : downloadFailure,
    error: pickError ?? choose.error ?? useCustom.error ?? stop.error,
  }
}

type ListActions = ReturnType<typeof useListActions>
type Editor = ReturnType<typeof useOpenRemindersEditorMutation>

const busyClass = "data-disabled:opacity-50"

function PickButton({ actions, label }: { actions: ListActions; label: string }) {
  return (
    <Button variant="outline" size="sm" focusableWhenDisabled disabled={actions.isBusy} className={busyClass} onClick={actions.pick}>
      {actions.isChecking ? "檢查中…" : label}
    </Button>
  )
}

function NoList({ actions }: { actions: ListActions }) {
  return (
    <>
      <p className="text-sm">還沒有清單。</p>
      <p className="text-xs text-pretty text-muted-foreground">{DOWNLOAD_NOTE}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" focusableWhenDisabled disabled={actions.isBusy} className={busyClass} onClick={actions.update}>
          {actions.isDownloading ? "下載中…" : "顯示預設清單"}
        </Button>
        <PickButton actions={actions} label="選擇自訂清單…" />
      </div>
    </>
  )
}

function ListInUse({ state, overview, actions }: { state: State; overview: Overview | undefined; actions: ListActions }) {
  const today = useToday()
  const isDefault = usesDefaultList(state)
  if (isFileMissing(state)) {
    return (
      <ReminderNotice>
        <TriangleAlert className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 text-pretty">{MISSING_FILE_TEXT}</span>
        <PickButton actions={actions} label="重新選擇…" />
      </ReminderNotice>
    )
  }
  return (
    <div className="flex items-center gap-2">
      <p className="min-w-0 flex-1 text-sm">
        {listSummary(state, overview?.check, today).map((part, index, parts) => (
          <span key={part} className="inline-block max-w-full break-words">
            {part}
            {index < parts.length - 1 && "・"}
          </span>
        ))}
      </p>
      {isDefault ? (
        <>
          <Button
            variant="ghost"
            size="sm"
            focusableWhenDisabled
            disabled={actions.isBusy}
            className="text-muted-foreground data-disabled:opacity-50"
            onClick={actions.stop}
          >
            停用
          </Button>
          <Button variant="outline" size="sm" focusableWhenDisabled disabled={actions.isBusy} className={busyClass} onClick={actions.update}>
            {actions.isDownloading ? "更新中…" : "立即更新"}
          </Button>
        </>
      ) : (
        <PickButton actions={actions} label="重新選擇…" />
      )}
    </div>
  )
}

function failureText(state: State, actions: ListActions, today: string): string | undefined {
  if (actions.downloadError) return `預設清單沒有套用：${friendlyError(actions.downloadError)}。`
  return updateFailureText(state, today)
}

interface ProblemsProps {
  state: State
  overview: Overview | undefined
  actions: ListActions
  editor: Editor
  releases: Editor
}

function CustomFileAdvice({ editor, releases }: { editor: Editor; releases: Editor }) {
  return (
    <>
      到網頁修正後重新下載，再選一次。
      <OpenEditorLink editor={editor} />
      <span className="mt-2 block">
        如果剛從網頁下載的檔案也不行，可能是這一版 launcher 太舊。
        <OpenReleasesLink releases={releases} />
      </span>
    </>
  )
}

function Problems({ state, overview, actions, editor, releases }: ProblemsProps) {
  const failure = failureText(state, actions, useToday())
  const isRefused = isListRefused(actions.downloadError ?? state.updateError)
  const check = state.hasFile ? overview?.check : undefined
  const { refused } = state
  return (
    <>
      {failure && (
        <UpdateFailure
          text={failure}
          isRetrying={actions.isDownloading}
          onRetry={actions.update}
          onDownload={isRefused ? () => releases.mutate() : undefined}
        />
      )}
      {Boolean(actions.error) && (
        <p role="alert" className="text-xs text-destructive">
          清單沒有換成功：{friendlyError(actions.error)}
        </p>
      )}
      {check?.ok === false && check.errors.length > 0 && (
        <ReminderProblems title={`目前的清單有 ${check.errors.length} 個問題，launcher 不會發送`} errors={check.errors}>
          {usesDefaultList(state) ? (
            <>
              先按「立即更新」。還是不行，可能是這一版 launcher 太舊。
              <OpenReleasesLink releases={releases} />
            </>
          ) : (
            <CustomFileAdvice editor={editor} releases={releases} />
          )}
        </ReminderProblems>
      )}
      {refused.length > 0 && (
        <ReminderProblems title={`${state.hasFile ? "新選的檔案" : "自訂清單"}有 ${refused.length} 個問題，沒有套用`} errors={refused}>
          {state.hasFile && "目前仍使用原本的清單。"}
          <CustomFileAdvice editor={editor} releases={releases} />
        </ReminderProblems>
      )}
    </>
  )
}

function helpText(state: State): string {
  if (!usesDefaultList(state)) return "要自己改內容，到 reminders 網頁設定並下載，再選擇那個檔案。"
  if (state.hasCustom) return "每天自動更新。要改自訂清單，到 reminders 網頁設定並下載，切到「自訂清單」後重新選擇。"
  return "每天自動更新。要自己改內容，到 reminders 網頁設定並下載，再選「自訂清單」。"
}

export function ListSection({ state, overview, onChange }: { state: State; overview: Overview | undefined; onChange: () => void }) {
  const actions = useListActions(state, onChange)
  const editor = useOpenRemindersEditorMutation()
  const releases = useOpenReleasesMutation()
  const headingId = useId()
  const noteId = useId()
  const isEmpty = hasNoList(state)
  return (
    <section id={SECTION_ID} tabIndex={-1} aria-labelledby={headingId} className="flex flex-col gap-2 outline-none">
      <h3 id={headingId} className={headingClass}>
        清單
      </h3>
      {isEmpty ? (
        <NoList actions={actions} />
      ) : (
        <>
          <fieldset aria-labelledby={headingId} aria-describedby={noteId}>
            <SegmentedRadio name="reminder-list" options={KINDS} value={actions.kindShown} onChange={actions.switchTo} />
          </fieldset>
          {!usesDefaultList(state) && (
            <p id={noteId} className="text-xs text-pretty text-muted-foreground">
              {DOWNLOAD_NOTE}
            </p>
          )}
          <ListInUse state={state} overview={overview} actions={actions} />
        </>
      )}
      <Problems state={state} overview={overview} actions={actions} editor={editor} releases={releases} />
      <OpenEditorError editor={releases} />
      <p id={usesDefaultList(state) ? noteId : undefined} className="text-xs text-pretty text-muted-foreground">
        {helpText(state)}
      </p>
      <div>
        <OpenEditorButton editor={editor} />
      </div>
      <OpenEditorError editor={editor} />
      <p aria-live="polite" className="text-xs text-success">
        {actions.isWebhookTaken ? "檔案裡的 webhook 已填入 Discord 設定" : ""}
      </p>
      <span className="sr-only" aria-live="polite">
        {actions.isApplied ? "已套用清單" : ""}
      </span>
    </section>
  )
}
