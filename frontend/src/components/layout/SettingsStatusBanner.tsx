import { useQueryClient } from "@tanstack/react-query"
import { useAtom } from "jotai"

import { type Status } from "@bindings/settings"
import { Button } from "@/components/ui/button"
import { alertSoundOptionsQueryKey, alertSoundSelectedQueryKey } from "@/queries/alertSound"
import { gamePathQueryKey } from "@/queries/gamePath"
import { loginsQueryKey } from "@/queries/logins"
import { remindersStateQueryKey } from "@/queries/reminders"
import { settingsStatusQueryKey, useSettingsStatusQuery } from "@/queries/settings"
import { dismissedBackupPathAtom } from "@/state/settings"

type BannerContent = {
  text: string
  retry: boolean
  dismissible: boolean
}

const statusUnreadable: BannerContent = {
  text: "讀不到設定檔狀態，畫面上的值可能不是已存的設定。",
  retry: true,
  dismissible: false,
}

function bannerContent(problem: string, backupPath: string, dismissedBackup: string): BannerContent | null {
  if (problem === "unreadable") {
    return {
      text: "設定檔目前讀不到（可能被其他程式鎖住），設定可能顯示成預設值，恢復前不會存檔。",
      retry: true,
      dismissible: false,
    }
  }
  if (problem === "corrupt") {
    return {
      text: "設定檔內容損壞，畫面上是預設值。下次存檔時會先把壞檔備份再重建。",
      retry: false,
      dismissible: false,
    }
  }
  if (backupPath !== "" && backupPath !== dismissedBackup) {
    return {
      text: `損壞的設定檔已備份到 ${backupPath}`,
      retry: false,
      dismissible: true,
    }
  }
  return null
}

function contentFor(isError: boolean, status: Status | undefined, dismissedBackup: string): BannerContent | null {
  if (isError) return statusUnreadable
  if (!status) return null
  return bannerContent(status.problem, status.backupPath, dismissedBackup)
}

export function SettingsStatusBanner() {
  const qc = useQueryClient()
  const { data, isError } = useSettingsStatusQuery()
  const [dismissedBackup, setDismissedBackup] = useAtom(dismissedBackupPathAtom)

  const content = contentFor(isError, data, dismissedBackup)
  if (!content) return null

  function reload() {
    for (const queryKey of [
      settingsStatusQueryKey,
      alertSoundOptionsQueryKey,
      alertSoundSelectedQueryKey,
      gamePathQueryKey,
      loginsQueryKey,
      remindersStateQueryKey,
    ]) {
      void qc.invalidateQueries({ queryKey })
    }
  }

  return (
    <output className="mx-4 mt-3 mb-3 flex items-center gap-2 rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-sm text-warning">
      <span className="min-w-0 flex-1 break-words text-pretty">{content.text}</span>
      {content.retry && (
        <Button variant="ghost" size="sm" onClick={reload}>
          重新讀取
        </Button>
      )}
      {content.dismissible && (
        <Button variant="ghost" size="sm" aria-label="關閉通知" onClick={() => setDismissedBackup(data?.backupPath ?? "")}>
          ✕
        </Button>
      )}
    </output>
  )
}
