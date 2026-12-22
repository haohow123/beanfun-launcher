import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Events } from "@wailsio/runtime"
import { useEffect } from "react"

import { Overview, Service as RemindersService, type TaskOwner } from "@bindings/reminders"
import { settingsStatusQueryKey } from "@/queries/settings"

export const remindersStateQueryKey = ["reminders", "state"] as const

export const remindersOverviewQueryKey = ["reminders", "overview"] as const

export const REMINDERS_CHANGED_EVENT = "reminders:changed"

const OVERVIEW_FRESH_MS = 10_000

export function useRemindersStateQuery() {
  return useQuery({
    queryKey: remindersStateQueryKey,
    queryFn: () => RemindersService.State(),
  })
}

export function useRemindersOverviewQuery() {
  const state = useRemindersStateQuery()
  return useQuery({
    queryKey: remindersOverviewQueryKey,
    queryFn: async () => {
      probe("READ")
      await RemindersService.State()
      return new Overview()
    },
    staleTime: OVERVIEW_FRESH_MS,
    enabled: state.data !== undefined,
  })
}

function probe(text: string) {
  const t = new Date().toISOString().slice(11, 23)
  void RemindersService.NoteDialogCancelled(`PROBE js ${t} ${text} vis=${document.visibilityState} focus=${String(document.hasFocus())}`)
}

export function refreshOnOpen(qc: QueryClient) {
  const q = qc.getQueryState(remindersOverviewQueryKey)
  probe(`refreshOnOpen age=${String(Date.now() - (q?.dataUpdatedAt ?? 0))} status=${String(q?.fetchStatus)}`)
  void qc.invalidateQueries({ queryKey: remindersStateQueryKey }, { cancelRefetch: false })
  const readAt = qc.getQueryState(remindersOverviewQueryKey)?.dataUpdatedAt ?? 0
  if (Date.now() - readAt < OVERVIEW_FRESH_MS) return
  void qc.invalidateQueries({ queryKey: remindersOverviewQueryKey }, { cancelRefetch: false })
}

export function useRemindersChangedBridge() {
  const qc = useQueryClient()
  useRemindersOverviewQuery()
  useEffect(() => {
    probe("mounted")
    window.addEventListener("focus", () => probe("dom focus"))
    window.addEventListener("blur", () => probe("dom blur"))
    document.addEventListener("visibilitychange", () => probe("dom visibility"))
  }, [])
  useEffect(() => Events.On(Events.Types.Common.WindowFocus, () => refreshOnOpen(qc)), [qc])
  useEffect(() => {
    return Events.On(REMINDERS_CHANGED_EVENT, () => {
      void qc.invalidateQueries({ queryKey: remindersStateQueryKey })
      void qc.invalidateQueries({ queryKey: remindersOverviewQueryKey })
    })
  }, [qc])
}

async function refreshState(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: settingsStatusQueryKey })
  await qc.invalidateQueries({ queryKey: remindersStateQueryKey })
}

async function refreshStateAndOverview(qc: QueryClient) {
  await refreshState(qc)
  await qc.invalidateQueries({ queryKey: remindersOverviewQueryKey })
}

export function useChooseRemindersMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (path: string) => RemindersService.Choose(path),
    onSettled: () => refreshStateAndOverview(qc),
  })
}

export function useUsePresetMutation() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: "always",
    mutationFn: () => RemindersService.UsePreset(),
    onSettled: () => refreshStateAndOverview(qc),
  })
}

export function useInstallTasksMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (replacing: TaskOwner) => RemindersService.InstallTasks(replacing),
    onSettled: () => refreshStateAndOverview(qc),
  })
}

export function useRemoveTasksMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (owner: TaskOwner) => RemindersService.RemoveTasks(owner),
    onSettled: () => refreshStateAndOverview(qc),
  })
}

export function useSetRemindersEnabledMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (on: boolean) => RemindersService.SetEnabled(on),
    onSettled: () => refreshState(qc),
  })
}

export function useHideReminderCardMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => RemindersService.SetCardHidden(true),
    onSettled: () => refreshState(qc),
  })
}

export function useSendTestReminderMutation() {
  return useMutation({ mutationFn: () => RemindersService.SendTest() })
}

export function useOpenRemindersEditorMutation() {
  return useMutation({ mutationFn: () => RemindersService.OpenEditor() })
}

export function noteRemindersDialogCancelled(detail: string) {
  void RemindersService.NoteDialogCancelled(detail)
}
