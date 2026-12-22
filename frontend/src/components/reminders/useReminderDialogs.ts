import { useQueryClient } from "@tanstack/react-query"
import { useSetAtom } from "jotai"

import { refreshOnOpen } from "@/queries/reminders"
import { upcomingVisitAtom } from "@/state/reminders"
import { openSettingsSectionAtom } from "@/state/settings"

export const UPCOMING_DIALOG_ID = "reminders-upcoming"

function findDialog(id: string): HTMLDialogElement | null {
  return document.querySelector<HTMLDialogElement>(`dialog#${id}`)
}

export function useReminderDialogs() {
  const qc = useQueryClient()
  const setUpcomingVisit = useSetAtom(upcomingVisitAtom)
  const openSettingsSection = useSetAtom(openSettingsSectionAtom)

  function openUpcoming() {
    const dialog = findDialog(UPCOMING_DIALOG_ID)
    if (!dialog || dialog.open) return
    setUpcomingVisit((visits) => visits + 1)
    refreshOnOpen(qc)
    dialog.showModal()
  }

  function openManage() {
    findDialog(UPCOMING_DIALOG_ID)?.close()
    openSettingsSection("reminders")
  }

  return { openUpcoming, openManage }
}
