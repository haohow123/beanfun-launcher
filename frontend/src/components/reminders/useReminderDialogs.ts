import { useQueryClient } from "@tanstack/react-query"
import { useSetAtom } from "jotai"

import { refreshOnOpen } from "@/queries/reminders"
import { type TasksDialogKind, tasksDialogAtom, upcomingVisitAtom } from "@/state/reminders"
import { openSettingsSectionAtom } from "@/state/settings"

export const UPCOMING_DIALOG_ID = "reminders-upcoming"
export const TASKS_DIALOG_ID = "reminders-tasks"
export const TASKS_SECTION_ID = "reminders-tasks-section"

function findDialog(id: string): HTMLDialogElement | null {
  return document.querySelector<HTMLDialogElement>(`dialog#${id}`)
}

export function useReminderDialogs() {
  const qc = useQueryClient()
  const setUpcomingVisit = useSetAtom(upcomingVisitAtom)
  const openSettingsSection = useSetAtom(openSettingsSectionAtom)
  const setTasksDialog = useSetAtom(tasksDialogAtom)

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

  function openTasks(kind: TasksDialogKind) {
    const dialog = findDialog(TASKS_DIALOG_ID)
    if (!dialog) return
    setTasksDialog(({ visit }) => ({ kind, visit: visit + 1 }))
    if (!dialog.open) dialog.showModal()
  }

  function closeTasks() {
    findDialog(TASKS_DIALOG_ID)?.close()
  }

  return { openUpcoming, openManage, openTasks, closeTasks }
}
