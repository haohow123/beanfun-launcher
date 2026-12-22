import { Dialogs } from "@wailsio/runtime"
import { useAtomValue, useSetAtom } from "jotai"
import { ChevronLeft, Play, Plus, TriangleAlert, X } from "lucide-react"
import { type FocusEvent, type ReactNode, type SyntheticEvent, useRef, useState } from "react"
import { flushSync } from "react-dom"

import { type Option, type Sound } from "@bindings/alertsound"
import { AppShell } from "@/components/layout/AppShell"
import { LoadError } from "@/components/LoadError"
import { REMINDER_CARD_ID } from "@/components/reminders/ReminderCard"
import { RemindersSettings } from "@/components/reminders/RemindersSettings"
import { sectionHeadingId, SettingsSection } from "@/components/settings/SettingsSection"
import { StaleHint } from "@/components/StaleHint"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { friendlyError, friendlyGameCheckProblem, friendlyGameCheckWarning, isDialogCancelled } from "@/lib/errors"
import { type SectionValue, warning } from "@/lib/sectionValue"
import {
  noteDialogCancelled,
  sameSound,
  useAddCustomAlertSoundMutation,
  useAlertSoundOptionsQuery,
  useAlertSoundSelectedQuery,
  usePreviewAlertSoundMutation,
  useRemoveCustomAlertSoundMutation,
  useSelectAlertSoundMutation,
} from "@/queries/alertSound"
import { useGamePathQuery, useSetGamePathMutation, useTestGamePathMutation } from "@/queries/gamePath"
import { type Appearance, useAppearanceQuery, useSetAppearanceMutation } from "@/queries/settings"
import { openSettingsSectionAtom, settingsOpenAtom, settingsOpenerAtom, settingsTargetAtom } from "@/state/settings"

const APPEARANCES: { value: Appearance; label: string }[] = [
  { value: "light", label: "淺色" },
  { value: "dark", label: "深色" },
  { value: "", label: "系統" },
]

// "none" is deliberately absent so 無聲 renders without a heading.
const GROUP_LABELS: Record<string, string> = {
  windows: "Windows",
  alarm: "鬧鐘",
  ring: "鈴聲",
  other: "其他",
  custom: "我的音檔",
}

function focusOnMount(el: HTMLElement | null) {
  el?.focus({ preventScroll: true })
  el?.closest(".page")?.scrollIntoView({ block: "start" })
}

export function SettingsPage() {
  const setSettingsOpen = useSetAtom(settingsOpenAtom)
  const opener = useAtomValue(settingsOpenerAtom)
  const target = useAtomValue(settingsTargetAtom)
  const openSettingsSection = useSetAtom(openSettingsSectionAtom)
  const options = useAlertSoundOptionsQuery()
  const selected = useAlertSoundSelectedQuery()
  const [lastError, setLastError] = useState<string>()
  const onMutationError = (err: unknown) => setLastError(friendlyError(err))
  const selectMutation = useSelectAlertSoundMutation({ onError: onMutationError })
  const previewMutation = usePreviewAlertSoundMutation({ onError: onMutationError })
  const addCustomMutation = useAddCustomAlertSoundMutation({ onError: onMutationError })
  const removeCustomMutation = useRemoveCustomAlertSoundMutation({ onError: onMutationError })

  const gamePath = useGamePathQuery()
  const gamePathSectionRef = useRef<HTMLDivElement>(null)
  const gamePathInputRef = useRef<HTMLInputElement>(null)
  const [gamePathInput, setGamePathInput] = useState<string>()
  const [gamePathError, setGamePathError] = useState<string>()
  const savedGamePath = gamePath.data?.setting ?? ""
  const gamePathValue = gamePathInput ?? savedGamePath
  const isEnvGamePath = gamePath.data?.source === "env"
  const onGamePathError = (err: unknown) => setGamePathError(friendlyError(err))
  const setGamePathMutation = useSetGamePathMutation({ onError: onGamePathError })
  const testGamePathMutation = useTestGamePathMutation()

  const appearance = useAppearanceQuery()
  const [appearanceError, setAppearanceError] = useState<string>()
  const setAppearanceMutation = useSetAppearanceMutation({ onError: (err) => setAppearanceError(friendlyError(err)) })

  async function goBack() {
    const trimmed = gamePathValue.trim()
    if (trimmed !== savedGamePath) {
      setGamePathError(undefined)
      try {
        await setGamePathMutation.mutateAsync(trimmed)
        setGamePathInput(undefined)
      } catch (err) {
        flushSync(() => {
          setGamePathError(friendlyError(err))
          openSettingsSection("game-path")
        })
        gamePathInputRef.current?.focus()
        return
      }
    }
    flushSync(() => setSettingsOpen(false))
    if (opener?.isConnected) opener.focus()
    else if (target === "reminders") document.getElementById(REMINDER_CARD_ID)?.focus()
  }

  function selectSound(snd: Sound) {
    setLastError(undefined)
    selectMutation.mutate(snd)
  }

  function previewSound(snd: Sound) {
    setLastError(undefined)
    previewMutation.mutate(snd)
  }

  function removeCustomSound(path: string) {
    setLastError(undefined)
    removeCustomMutation.mutate(path)
  }

  async function handleAddSound() {
    setLastError(undefined)
    let path: string
    try {
      path = await Dialogs.OpenFile({
        Title: "選擇提示音",
        CanChooseFiles: true,
        CanChooseDirectories: false,
        AllowsMultipleSelection: false,
        Filters: [{ DisplayName: "WAV 音檔 (*.wav)", Pattern: "*.wav" }],
      })
    } catch (err) {
      if (isDialogCancelled(err)) {
        noteDialogCancelled(err instanceof Error ? err.message : String(err))
        return
      }
      setLastError(friendlyError(err))
      return
    }
    // macOS reports cancellation as an empty path, not a rejection.
    if (!path) {
      noteDialogCancelled("empty path")
      return
    }
    addCustomMutation.mutate(path)
  }

  function saveGamePath(path: string) {
    if (setGamePathMutation.isPending && setGamePathMutation.variables === path) return
    setGamePathError(undefined)
    setGamePathMutation.mutate(path, { onSuccess: () => setGamePathInput(undefined) })
  }

  // Skips the auto-save when focus is moving to one of this section's own buttons, so their click isn't swallowed by the save disabling them mid-click.
  function handleGamePathBlur(e: FocusEvent<HTMLInputElement>) {
    const trimmed = gamePathValue.trim()
    if (trimmed === savedGamePath) return
    const next = e.relatedTarget
    if (next instanceof Node && gamePathSectionRef.current?.contains(next)) return
    saveGamePath(trimmed)
  }

  function handleGamePathSubmit(e: SyntheticEvent<HTMLFormElement, SubmitEvent>) {
    e.preventDefault()
    const trimmed = gamePathValue.trim()
    if (trimmed === savedGamePath) return
    saveGamePath(trimmed)
  }

  function handleRestoreGamePath() {
    setGamePathInput(undefined)
    setGamePathError(undefined)
    testGamePathMutation.reset()
  }

  function handleClearGamePath() {
    testGamePathMutation.reset()
    setGamePathInput("")
    saveGamePath("")
  }

  // Under an env override the input is disabled and may hold a stale setting value, so testing always asks the backend for the effective path instead.
  function handleTestGamePath() {
    testGamePathMutation.mutate(isEnvGamePath ? "" : gamePathValue.trim())
  }

  async function handleBrowseGamePath() {
    setGamePathError(undefined)
    testGamePathMutation.reset()
    let path: string
    try {
      path = await Dialogs.OpenFile({
        Title: "選擇 MapleStory.exe",
        CanChooseFiles: true,
        CanChooseDirectories: false,
        AllowsMultipleSelection: false,
        Filters: [
          { DisplayName: "MapleStory.exe", Pattern: "MapleStory.exe" },
          { DisplayName: "執行檔 (*.exe)", Pattern: "*.exe" },
        ],
      })
    } catch (err) {
      if (isDialogCancelled(err)) {
        noteDialogCancelled(err instanceof Error ? err.message : String(err))
        return
      }
      setGamePathError(friendlyError(err))
      return
    }
    // macOS reports cancellation as an empty path, not a rejection.
    if (!path) {
      noteDialogCancelled("empty path")
      return
    }
    setGamePathInput(path)
    saveGamePath(path)
  }

  function retryAlertSound() {
    void options.refetch()
    void selected.refetch()
  }

  function retryGamePath() {
    void gamePath.refetch()
  }

  function isChecked(snd: Sound): boolean {
    return !!selected.data && sameSound(snd, selected.data.sound)
  }

  function renderRow(opt: Option) {
    const isNone = opt.sound.kind === "none"
    const isCustom = opt.sound.kind === "custom"
    return (
      <li key={`${opt.sound.kind}:${opt.sound.name ?? ""}:${opt.sound.path ?? ""}`} className="flex items-center gap-2 px-3 py-2">
        <label className="flex flex-1 items-center gap-2">
          <input type="radio" name="alert-sound" className="size-4" checked={isChecked(opt.sound)} onChange={() => selectSound(opt.sound)} />
          <span className="flex-1 text-sm">{opt.label}</span>
        </label>
        {opt.missing && (
          <span className="flex items-center gap-1 text-xs text-warning">
            <TriangleAlert className="size-3.5" />
            找不到檔案
          </span>
        )}
        {!isNone && (
          <Button variant="ghost" size="icon-sm" aria-label={`試聽 ${opt.label}`} title="試聽" disabled={opt.missing} onClick={() => previewSound(opt.sound)}>
            <Play />
          </Button>
        )}
        {isCustom && opt.sound.path && (
          <Button variant="ghost" size="icon-sm" aria-label={`從清單移除 ${opt.label}`} title="從清單移除" onClick={() => removeCustomSound(opt.sound.path!)}>
            <X />
          </Button>
        )}
      </li>
    )
  }

  function renderGroupHeading(text: string) {
    return <li className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground">{text}</li>
  }

  function renderList() {
    if (options.isPending) {
      return <p className="p-3 text-sm text-muted-foreground">載入中…</p>
    }
    if (options.isLoadingError) {
      return <LoadError subject="提示音" error={options.error} onRetry={retryAlertSound} size="sm" className="p-3" />
    }
    if (options.data.length === 0) {
      return <p className="p-3 text-sm text-muted-foreground">沒有可用的提示音，請按「加入音檔…」</p>
    }
    const rows: ReactNode[] = []
    let lastGroup: string | undefined
    for (const opt of options.data) {
      if (opt.group !== lastGroup) {
        const label = GROUP_LABELS[opt.group]
        if (label) rows.push(renderGroupHeading(label))
        lastGroup = opt.group
      }
      rows.push(renderRow(opt))
    }
    return (
      <fieldset className="min-w-0">
        <legend className="sr-only">伺服器開機提示音</legend>
        <ul className="flex max-h-72 flex-col divide-y overflow-y-auto">{rows}</ul>
      </fieldset>
    )
  }

  function gamePathPlaceholder(): string {
    if (isEnvGamePath || gamePath.data === undefined) return ""
    if (gamePath.data?.detected) return gamePath.data.detected
    return "找不到遊戲，請按瀏覽選擇 MapleStory.exe"
  }

  // envGamePathInvalidMessage is the shared copy for an env-overridden game path that fails checkGameExe, used by both the test result and the effective-path hint.
  function envGamePathInvalidMessage(): string {
    return "環境變數 BEANFUN_GAME_EXE 指定的路徑無效"
  }

  function renderGamePathTestResult() {
    const result = testGamePathMutation.data
    if (!result) return null
    if (result.ok) {
      return (
        <div className="flex flex-col gap-0.5 text-xs">
          <p className="text-success">✓ 找到遊戲：{result.path}</p>
          {result.warnings?.map((w) => (
            <p key={w} className="text-warning">
              ⚠ {friendlyGameCheckWarning(w)}
            </p>
          ))}
        </div>
      )
    }
    if (isEnvGamePath) {
      return <p className="text-xs text-destructive">{envGamePathInvalidMessage()}</p>
    }
    return <p className="text-xs text-destructive">{friendlyGameCheckProblem(result.problem ?? "")}</p>
  }

  // Under an env override the browse button is disabled, so this must not tell the user to click it — the env notice above already names the offending path.
  function renderGamePathEffectiveHint() {
    if (!gamePath.data || gamePath.data.check.ok) return null
    if (isEnvGamePath) {
      return (
        <p className="flex items-center gap-1 text-xs text-warning">
          <TriangleAlert className="size-3.5" />
          {envGamePathInvalidMessage()}
        </p>
      )
    }
    return (
      <p className="flex items-center gap-1 text-xs text-warning">
        <TriangleAlert className="size-3.5" />
        {friendlyGameCheckProblem(gamePath.data.check.problem ?? "")}
      </p>
    )
  }

  function renderGamePathEnvNotice() {
    if (!isEnvGamePath) return null
    return (
      <p className="flex items-center gap-1 text-xs text-warning">
        <TriangleAlert className="size-3.5" />
        目前由環境變數 BEANFUN_GAME_EXE 指定：{gamePath.data?.effective}，這裡的設定不會生效
      </p>
    )
  }

  function appearanceValue(): SectionValue {
    if (appearanceError) return warning("沒有存檔")
    return { text: APPEARANCES.find(({ value }) => value === appearance.data)?.label ?? "" }
  }

  function gamePathSummary(): SectionValue {
    if (gamePathError) return warning("路徑沒有存檔")
    if (gamePath.isLoadingError) return warning("讀不到設定")
    if (!gamePath.data) return { text: "讀取中…" }
    if (!gamePath.data.check.ok) return warning("找不到遊戲")
    if (isEnvGamePath) return { text: "環境變數指定" }
    return { text: savedGamePath ? "自訂位置" : "自動偵測" }
  }

  function alertSoundValue(): SectionValue {
    if (options.isLoadingError || selected.isLoadingError) return warning("讀不到設定")
    if (!options.data || !selected.data) return { text: "讀取中…" }
    if (selected.data.missing) return warning("找不到音檔")
    return { text: options.data.find((opt) => isChecked(opt.sound))?.label ?? "" }
  }

  return (
    <AppShell mainClassName="flex-col items-stretch p-0">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background px-4 py-3">
        <Button variant="outline" size="sm" ref={target ? undefined : focusOnMount} onClick={goBack}>
          <ChevronLeft />
          返回
        </Button>
        <h1 className="text-base font-semibold">設定</h1>
      </div>

      <SettingsSection id="appearance" title="外觀" value={appearanceValue()}>
        <fieldset>
          <legend className="sr-only">外觀</legend>
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-rim bg-slot p-1">
            {APPEARANCES.map(({ value, label }) => (
              <label
                key={label}
                className="cursor-pointer rounded-md py-1 text-center text-sm hover:bg-hover has-[:checked]:bg-highlight has-[:checked]:text-on-highlight has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-0 has-[:focus-visible]:outline-highlight has-[:disabled]:cursor-default has-[:disabled]:opacity-50"
              >
                <input
                  type="radio"
                  name="appearance"
                  className="sr-only"
                  checked={appearance.data === value}
                  disabled={appearance.isPending}
                  onChange={() => {
                    setAppearanceError(undefined)
                    setAppearanceMutation.mutate(value)
                  }}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        {appearanceError && <p className="text-xs text-destructive">{appearanceError}</p>}
      </SettingsSection>

      <SettingsSection id="game-path" title="遊戲位置" value={gamePathSummary()}>
        <div ref={gamePathSectionRef} className="flex flex-col gap-2">
          <p id="game-path-hint" className="text-xs text-muted-foreground">
            自訂 MapleStory.exe 的位置，留空則自動偵測
          </p>

          {gamePath.isRefetchError && <StaleHint subject="遊戲位置" isFetching={gamePath.isFetching} onRetry={retryGamePath} />}
          {gamePath.isLoadingError && (
            <div className="flex items-center gap-1">
              <p role="alert" className="min-w-0 text-xs text-destructive">
                讀不到遊戲位置：{friendlyError(gamePath.error)}
              </p>
              <Button variant="outline" size="xs" className="shrink-0" onClick={retryGamePath}>
                重試
              </Button>
            </div>
          )}

          <form className="flex items-center gap-2" onSubmit={handleGamePathSubmit}>
            <input
              ref={gamePathInputRef}
              type="text"
              spellCheck={false}
              aria-labelledby={sectionHeadingId("game-path")}
              aria-describedby="game-path-hint"
              className="slot h-7 flex-1 px-2 text-sm outline-none placeholder:text-muted-foreground"
              value={gamePathValue}
              placeholder={gamePathPlaceholder()}
              disabled={isEnvGamePath}
              onChange={(e) => {
                testGamePathMutation.reset()
                setGamePathInput(e.target.value)
              }}
              onBlur={handleGamePathBlur}
            />
            <Button type="button" variant="outline" size="sm" disabled={isEnvGamePath || setGamePathMutation.isPending} onClick={handleBrowseGamePath}>
              瀏覽…
            </Button>
            {savedGamePath && (
              <Button type="button" variant="ghost" size="sm" disabled={isEnvGamePath || setGamePathMutation.isPending} onClick={handleClearGamePath}>
                清除
              </Button>
            )}
          </form>

          {renderGamePathEnvNotice()}

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={testGamePathMutation.isPending || setGamePathMutation.isPending} onClick={handleTestGamePath}>
              {testGamePathMutation.isPending ? "測試中…" : "測試"}
            </Button>
            <div aria-live="polite">{renderGamePathTestResult()}</div>
          </div>

          {gamePathError && (
            <div className="flex items-center gap-2">
              <p role="alert" className="text-xs text-destructive">
                {gamePathError}
              </p>
              {gamePathInput !== undefined && (
                <Button variant="ghost" size="sm" onClick={handleRestoreGamePath}>
                  還原
                </Button>
              )}
            </div>
          )}
          {renderGamePathEffectiveHint()}
        </div>
      </SettingsSection>

      <RemindersSettings />

      <SettingsSection id="alert-sound" title="伺服器開機提示音" value={alertSoundValue()}>
        <p className="text-xs text-muted-foreground">伺服器從關閉變成開啟時播放</p>

        {(options.isRefetchError || selected.isRefetchError) && (
          <StaleHint subject="提示音" isFetching={options.isFetching || selected.isFetching} onRetry={retryAlertSound} />
        )}
        {selected.isLoadingError && !options.isLoadingError && (
          <div className="flex items-center gap-1">
            <p role="alert" className="min-w-0 text-xs text-destructive">
              讀不到目前選的提示音：{friendlyError(selected.error)}
            </p>
            <Button variant="outline" size="xs" className="shrink-0" onClick={retryAlertSound}>
              重試
            </Button>
          </div>
        )}

        <Card className="gap-0 py-0">{renderList()}</Card>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleAddSound}>
            <Plus />
            加入音檔…
          </Button>
          <span className="text-xs text-muted-foreground">只支援 WAV 檔</span>
        </div>

        {lastError && <p className="text-xs text-destructive">{lastError}</p>}
      </SettingsSection>
    </AppShell>
  )
}
