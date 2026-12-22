import { useRef } from "react"

import { type State } from "@bindings/reminders"
import { ConfirmDialog } from "@/components/ConfirmDialog"
import { ReminderProblems } from "@/components/reminders/ReminderNotice"
import { Button } from "@/components/ui/button"
import { friendlyError } from "@/lib/errors"
import { type useUsePresetMutation } from "@/queries/reminders"

export type Preset = ReturnType<typeof useUsePresetMutation>

const TITLE_ID = "reminders-preset-title"

interface ButtonProps {
  preset: Preset
  disabled: boolean
  onUse: () => void
}

export function UsePresetButton({ preset, disabled, onUse }: ButtonProps) {
  return (
    <Button size="sm" focusableWhenDisabled disabled={disabled} className="data-disabled:opacity-50" onClick={onUse}>
      {preset.isPending ? "下載中…" : "使用預設清單"}
    </Button>
  )
}

export function UpdatePresetButton({ state, preset, disabled, onUse }: ButtonProps & { state: State }) {
  const dialog = useRef<HTMLDialogElement>(null)

  const idleLabel = state.preset ? "更新行事曆" : "更新行事曆…"

  function update() {
    if (state.preset) onUse()
    else dialog.current?.showModal()
  }

  function replace() {
    dialog.current?.close()
    onUse()
  }

  return (
    <>
      <Button variant="outline" size="sm" focusableWhenDisabled disabled={disabled} className="data-disabled:opacity-50" onClick={update}>
        {preset.isPending ? "更新中…" : idleLabel}
      </Button>
      <ConfirmDialog ref={dialog} aria-labelledby={TITLE_ID}>
        <h1 id={TITLE_ID} className="text-base font-semibold">
          更新成最新的預設清單？
        </h1>
        <ul className="flex list-disc flex-col gap-1.5 pl-4.5 text-sm text-pretty">
          <li>目前的提醒和活動會整份換掉，包括你自己改過的。</li>
          <li>Discord 頻道和要標記的身分組會保留。</li>
          <li>你原本的檔案不會變，重新選擇它就能換回來。</li>
        </ul>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => dialog.current?.close()}>
            取消
          </Button>
          <Button size="sm" onClick={replace}>
            更新
          </Button>
        </div>
      </ConfirmDialog>
    </>
  )
}

export function PresetOutcome({ preset, hasFile }: { preset: Preset; hasFile: boolean }) {
  if (preset.isPending) return null
  if (preset.isError) {
    return (
      <p role="alert" className="text-xs text-destructive">
        {hasFile ? "行事曆沒有更新" : "預設清單沒有套用"}：{friendlyError(preset.error)}
      </p>
    )
  }
  if (preset.data?.ok !== false) return null
  return (
    <ReminderProblems title={`預設清單有 ${preset.data.errors.length} 個問題，沒有套用`} errors={preset.data.errors}>
      {hasFile && "目前仍使用原本的設定。"}可能是 launcher 的版本太舊，更新 launcher 後再試一次。
    </ReminderProblems>
  )
}
