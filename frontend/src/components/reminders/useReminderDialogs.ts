import { useQueryClient } from "@tanstack/react-query"
import { useSetAtom } from "jotai"

import { refreshOldOverview } from "@/queries/reminders"
import { manageVisitAtom, type TasksDialogKind, tasksDialogAtom, upcomingVisitAtom } from "@/state/reminders"

export const UPCOMING_DIALOG_ID = "reminders-upcoming"
export const MANAGE_DIALOG_ID = "reminders-manage"
export const TASKS_DIALOG_ID = "reminders-tasks"
export const TASKS_SECTION_ID = "reminders-tasks-section"

function findDialog(id: string): HTMLDialogElement | null {
  return document.querySelector<HTMLDialogElement>(`dialog#${id}`)
}

export function useReminderDialogs() {
  const qc = useQueryClient()
  const setUpcomingVisit = useSetAtom(upcomingVisitAtom)
  const setManageVisit = useSetAtom(manageVisitAtom)
  const setTasksDialog = useSetAtom(tasksDialogAtom)

  function show(id: string, setVisit: typeof setUpcomingVisit) {
    const dialog = findDialog(id)
    if (!dialog || dialog.open) return
    setVisit((visits) => visits + 1)
    refreshOldOverview(qc)
    dialog.showModal()
  }

  function openUpcoming() {
    if (findDialog(UPCOMING_DIALOG_ID)?.open) findDialog(MANAGE_DIALOG_ID)?.close()
    else show(UPCOMING_DIALOG_ID, setUpcomingVisit)
  }

  function openManage() {
    if (findDialog(MANAGE_DIALOG_ID)?.open) findDialog(UPCOMING_DIALOG_ID)?.close()
    else show(MANAGE_DIALOG_ID, setManageVisit)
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
