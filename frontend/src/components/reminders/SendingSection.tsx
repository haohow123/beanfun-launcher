import { useAtom } from "jotai"
import { type SyntheticEvent, useId, useState } from "react"

import { Channel, type CheckResult, type Overview, type State } from "@bindings/reminders"
import { LoadError } from "@/components/LoadError"
import { ReminderProblems } from "@/components/reminders/ReminderNotice"
import { SegmentedRadio } from "@/components/SegmentedRadio"
import { Button } from "@/components/ui/button"
import { friendlyError } from "@/lib/errors"
import { hasNoList, needsWebhook, testFailureText } from "@/lib/reminders"
import { cn } from "@/lib/utils"
import {
  useDiscordQuery,
  useIsSavingDiscord,
  useSaveDiscordMutation,
  type useSendTestReminderMutation,
  useSetReminderChannelMutation,
} from "@/queries/reminders"
import { type DiscordDraft, discordDraftAtom } from "@/state/reminders"

export const headingClass = "text-xs font-semibold text-muted-foreground"

const CHANNELS = [
  { value: Channel.ChannelOff, label: "關" },
  { value: Channel.ChannelWindows, label: "Windows 通知" },
  { value: Channel.ChannelDiscord, label: "Discord" },
]

type TestMutation = ReturnType<typeof useSendTestReminderMutation>

function unsavedOnly({ webhook, role }: DiscordDraft, saved: DiscordDraft | undefined): DiscordDraft {
  return {
    ...(webhook !== undefined && webhook !== (saved?.webhook ?? "") && { webhook }),
    ...(role !== undefined && role !== (saved?.role ?? "") && { role }),
  }
}

function useDiscordForm(isShown: boolean) {
  const saved = useDiscordQuery(isShown)
  const save = useSaveDiscordMutation()
  const isSaving = useIsSavingDiscord()
  const [draft, setDraft] = useAtom(discordDraftAtom)
  const webhook = draft.webhook ?? saved.data?.webhook ?? ""
  const role = draft.role ?? saved.data?.role ?? ""
  return {
    saved,
    save,
    webhook,
    role,
    isDirty: webhook.trim() !== (saved.data?.webhook ?? "") || role.trim() !== (saved.data?.role ?? ""),
    edit: (change: DiscordDraft) => {
      save.reset()
      const edited = { ...draft, ...change }
      setDraft(isSaving ? edited : unsavedOnly(edited, saved.data))
    },
    submit: () => {
      void save.mutateAsync({ webhook, role }).then(
        (problems) => {
          if (problems.length === 0) setDraft((current) => (current === draft ? {} : current))
        },
        () => undefined,
      )
    },
  }
}

type DiscordForm = ReturnType<typeof useDiscordForm>

function saveStatus({ save, isDirty }: DiscordForm): { text: string; className: string } {
  if (save.isSuccess && save.data.length === 0) return { text: "已儲存", className: "text-success" }
  return { text: isDirty && !save.isPending ? "還沒儲存" : "", className: "text-muted-foreground" }
}

function DiscordFields({ form, onSubmit }: { form: DiscordForm; onSubmit: () => void }) {
  const [isRevealed, setIsRevealed] = useState(false)
  const webhookId = useId()
  const roleId = useId()
  const safetyId = useId()
  const problemsId = useId()
  const { saved, save, isDirty } = form
  const status = saveStatus(form)
  const problems = save.data ?? []

  function handleSubmit(event: SyntheticEvent<HTMLFormElement, SubmitEvent>) {
    event.preventDefault()
    if (isDirty && !save.isPending) onSubmit()
  }

  if (saved.isPending && saved.errorUpdateCount === 0) return <p className="text-xs text-muted-foreground">讀取 Discord 設定中…</p>
  if (!saved.data) {
    return <LoadError size="sm" subject="Discord 設定" error={saved.error} onRetry={() => void saved.refetch()} isRetrying={saved.isFetching} />
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
      <div className="flex flex-col gap-1">
        <label htmlFor={webhookId} className="text-xs font-medium">
          Webhook 網址
        </label>
        <div className="flex gap-2">
          <input
            id={webhookId}
            type={isRevealed ? "text" : "password"}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={`${safetyId} ${problemsId}`}
            className="slot h-7 min-w-0 flex-1 px-2 text-sm outline-none [&::-ms-reveal]:hidden"
            value={form.webhook}
            onChange={(event) => form.edit({ webhook: event.target.value })}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={isRevealed ? "隱藏 webhook 網址" : "顯示 webhook 網址"}
            onClick={() => setIsRevealed((shown) => !shown)}
          >
            {isRevealed ? "隱藏" : "顯示"}
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={roleId} className="text-xs font-medium">
          身分組 ID（選填，要 @ 誰就填）
        </label>
        <input
          id={roleId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          aria-describedby={problemsId}
          className="slot h-7 px-2 text-sm outline-none"
          value={form.role}
          onChange={(event) => form.edit({ role: event.target.value })}
        />
      </div>
      <div id={problemsId} className="empty:hidden">
        {problems.length > 0 && (
          <ReminderProblems title={`有 ${problems.length} 個問題，沒有儲存`} errors={problems}>
            修正後再按儲存。
          </ReminderProblems>
        )}
        {save.isError && (
          <p role="alert" className="text-xs text-destructive">
            {friendlyError(save.error)}
          </p>
        )}
      </div>
      <div className="flex items-center justify-end gap-2">
        <span aria-live="polite" className={cn("text-xs", status.className)}>
          {status.text}
        </span>
        <Button type="submit" size="sm" focusableWhenDisabled disabled={!isDirty || save.isPending} className="data-disabled:opacity-50">
          {save.isPending ? "儲存中…" : "儲存"}
        </Button>
      </div>
      <p id={safetyId} className="text-xs text-pretty text-muted-foreground">
        拿到 webhook 的人都能在頻道發訊息，不要給別人。
      </p>
    </form>
  )
}

function SendingHint({ id, channel, state, hasDraft }: { id: string; channel: Channel; state: State; hasDraft: boolean }) {
  const isMissing = channel === Channel.ChannelDiscord && !state.hasWebhook
  function text(): string {
    if (!state.hasFile) return "有清單後才會發送。"
    if (channel === Channel.ChannelOff) return "不會發任何提醒，近期提醒照樣看得到。"
    if (isMissing) return hasDraft ? "按儲存後才會發送。" : "貼上 webhook 後才會發送。"
    return "launcher 開著時才發，關掉的期間不會發。"
  }
  return (
    <p id={id} className={isMissing && state.hasFile ? "text-warning" : "text-muted-foreground"}>
      {text()}
    </p>
  )
}

function testOutcome(test: TestMutation): { text: string; className: string } {
  if (test.isPending) return { text: "送出中…最多等 30 秒。", className: "text-muted-foreground" }
  if (test.isError) return { text: friendlyError(test.error), className: "text-destructive" }
  if (!test.data) return { text: "", className: "" }
  if (!test.data.ok) return { text: testFailureText(test.data), className: "text-destructive" }
  if (test.data.channel === Channel.ChannelDiscord) return { text: "已送出。到 Discord 頻道確認有沒有收到。", className: "text-success" }
  return { text: "已送出。右下角應該會跳出通知；沒看到的話，檢查 Windows 的通知設定和專注模式。", className: "text-success" }
}

function testHint(state: State, check: CheckResult | undefined, isDirty: boolean): string {
  if (!check) return ""
  if (!check.ok) return "清單沒有問題後才能測試"
  if (state.channel === Channel.ChannelWindows) return "在這台電腦跳 Windows 通知"
  if (needsWebhook(state)) return "先儲存 webhook"
  return isDirty ? "會發到頻道，用已儲存的設定" : "會發到頻道"
}

interface TestRowProps {
  state: State
  check: CheckResult | undefined
  isDirty: boolean
  isSwitching: boolean
  test: TestMutation
}

function TestRow({ state, check, isDirty, isSwitching, test }: TestRowProps) {
  const isReady = check?.ok === true && !needsWebhook(state) && !isSwitching
  const outcome = testOutcome(test)
  const idleLabel = state.channel === Channel.ChannelWindows ? "跳一則測試通知" : "發送測試訊息"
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
        <span className="min-w-0 text-xs text-muted-foreground">{testHint(state, check, isDirty)}</span>
      </div>
      <p aria-live="polite" className={cn("text-xs text-pretty not-empty:mt-2", outcome.className)}>
        {outcome.text}
      </p>
    </div>
  )
}

export function SendingSection({ state, overview, test }: { state: State; overview: Overview | undefined; test: TestMutation }) {
  const setChannel = useSetReminderChannelMutation()
  const channel = setChannel.isPending ? setChannel.variables : state.channel
  const isDiscordShown = state.hasFile && channel === Channel.ChannelDiscord
  const form = useDiscordForm(isDiscordShown)
  const headingId = useId()
  const hintId = useId()
  const elsewhereId = useId()
  const elsewhere = overview?.tasks.count ?? 0

  return (
    <section className="flex flex-col gap-3 border-t pt-3">
      <h3 id={headingId} className={headingClass}>
        提醒
      </h3>
      <fieldset aria-labelledby={headingId} aria-describedby={elsewhere > 0 ? elsewhereId : hintId}>
        <SegmentedRadio
          name="reminder-channel"
          options={CHANNELS.map((option) => ({ ...option, disabled: hasNoList(state) || (!state.hasFile && option.value !== Channel.ChannelOff) }))}
          value={channel}
          onChange={(value) => {
            test.reset()
            setChannel.mutate(value)
          }}
        />
      </fieldset>
      <div className="flex flex-col gap-1 text-xs text-pretty">
        {elsewhere > 0 ? (
          <p id={elsewhereId} className={channel === Channel.ChannelOff ? "text-muted-foreground" : "text-warning"}>
            {channel === Channel.ChannelOff
              ? `這台電腦另有 ${elsewhere} 個提醒排程，不受這裡影響，仍會照常發。`
              : `這台電腦另有 ${elsewhere} 個提醒排程在發，launcher 不另外發，避免重複。`}
          </p>
        ) : (
          <SendingHint id={hintId} channel={channel} state={state} hasDraft={form.webhook.trim() !== ""} />
        )}
        {setChannel.isError && (
          <p role="alert" className="text-destructive">
            {friendlyError(setChannel.error)}
          </p>
        )}
      </div>
      {isDiscordShown && (
        <DiscordFields
          form={form}
          onSubmit={() => {
            test.reset()
            form.submit()
          }}
        />
      )}
      {state.hasFile && channel !== Channel.ChannelOff && (
        <TestRow state={state} check={overview?.check} isDirty={form.isDirty} isSwitching={setChannel.isPending} test={test} />
      )}
    </section>
  )
}
