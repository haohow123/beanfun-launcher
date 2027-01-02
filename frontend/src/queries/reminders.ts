import { type QueryClient, useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Events } from "@wailsio/runtime"
import { useEffect, useRef, useState } from "react"

import { type Channel, Service as RemindersService, type State } from "@bindings/reminders"
import { dayOf, withTaskDone } from "@/lib/reminders"
import { settingsStatusQueryKey } from "@/queries/settings"

export const remindersStateQueryKey = ["reminders", "state"] as const

export const remindersOverviewQueryKey = ["reminders", "overview"] as const

const discordQueryKey = ["reminders", "discord"] as const

export const REMINDERS_CHANGED_EVENT = "reminders:changed"

const OVERVIEW_FRESH_MS = 10_000

export function useRemindersStateQuery() {
  return useQuery({
    networkMode: "always",
    queryKey: remindersStateQueryKey,
    queryFn: () => RemindersService.State(),
  })
}

export function useRemindersOverviewQuery() {
  const state = useRemindersStateQuery()
  return useQuery({
    networkMode: "always",
    queryKey: remindersOverviewQueryKey,
    queryFn: () => RemindersService.Overview(),
    staleTime: OVERVIEW_FRESH_MS,
    enabled: state.data?.hasFile === true,
  })
}

export function useToday(): string {
  return dayOf(useRemindersStateQuery().dataUpdatedAt)
}

export function useDiscordQuery(enabled: boolean) {
  return useQuery({ queryKey: discordQueryKey, queryFn: () => RemindersService.Discord(), enabled })
}

export function refreshOnOpen(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: remindersStateQueryKey }, { cancelRefetch: false })
  const readAt = qc.getQueryState(remindersOverviewQueryKey)?.dataUpdatedAt ?? 0
  if (Date.now() - readAt < OVERVIEW_FRESH_MS) return
  void qc.invalidateQueries({ queryKey: remindersOverviewQueryKey }, { cancelRefetch: false })
}

export function useRemindersChangedBridge() {
  const qc = useQueryClient()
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
    onSettled: () => Promise.all([refreshStateAndOverview(qc), qc.invalidateQueries({ queryKey: discordQueryKey })]),
  })
}

export function useDefaultListMutation() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: "always",
    mutationFn: () => RemindersService.UseDefaultList(),
    onSettled: () => refreshStateAndOverview(qc),
  })
}

export function useCustomListMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => RemindersService.UseCustomList(),
    onSettled: () => refreshStateAndOverview(qc),
  })
}

export function useStopDefaultListMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => RemindersService.StopDefaultList(),
    onSettled: () => refreshStateAndOverview(qc),
  })
}

export function useSetReminderChannelMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (channel: Channel) => RemindersService.SetChannel(channel),
    onSettled: () => refreshState(qc),
  })
}

const saveDiscordMutationKey = ["reminders", "saveDiscord"] as const

export function useIsSavingDiscord() {
  return useIsMutating({ mutationKey: saveDiscordMutationKey }) > 0
}

export function useSaveDiscordMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: saveDiscordMutationKey,
    mutationFn: ({ webhook, role }: { webhook: string; role: string }) => RemindersService.SaveDiscord(webhook, role),
    onSettled: () => Promise.all([refreshState(qc), qc.invalidateQueries({ queryKey: discordQueryKey })]),
  })
}

export function useHideReminderCardMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => RemindersService.SetCardHidden(true),
    onSettled: () => refreshState(qc),
  })
}

const taskDoneMutationKey = ["reminders", "taskDone"] as const

interface TaskTick {
  day: string
  name: string
  isDone: boolean
}

function useSetTaskDoneMutation() {
  const qc = useQueryClient()

  function show({ day, name, isDone }: TaskTick) {
    qc.setQueryData<State>(remindersStateQueryKey, (state) => state && withTaskDone(state, day, name, isDone))
  }

  return useMutation({
    networkMode: "always",
    mutationKey: taskDoneMutationKey,
    scope: { id: taskDoneMutationKey.join(":") },
    mutationFn: ({ day, name, isDone }: TaskTick) => RemindersService.SetTaskDone(day, name, isDone),
    onMutate: async (tick) => {
      await qc.cancelQueries({ queryKey: remindersStateQueryKey })
      show(tick)
    },
    onSuccess: (_saved, tick) => show(tick),
    onError: (_error, tick) => show({ ...tick, isDone: !tick.isDone }),
    onSettled: () => {
      if (qc.isMutating({ mutationKey: taskDoneMutationKey }) === 1) void refreshState(qc)
    },
  })
}

export function useTaskTicks(day: string) {
  const { mutateAsync } = useSetTaskDoneMutation()
  const clicks = useRef(0)
  const [failure, setFailure] = useState<{ error: unknown; lastClick: number }>()
  const [unsaved, setUnsaved] = useState<ReadonlyMap<string, { day: string; isDone: boolean; click: number }>>(new Map())

  function setDone(name: string, isDone: boolean) {
    clicks.current += 1
    const click = clicks.current
    setUnsaved((current) => new Map(current).set(name, { day, isDone, click }))
    void mutateAsync({ day, name, isDone })
      .then(
        () => setFailure((current) => (current && click > current.lastClick ? undefined : current)),
        (error: unknown) => setFailure({ error, lastClick: clicks.current }),
      )
      .finally(() => setUnsaved((current) => new Map([...current].filter(([, tick]) => tick.click !== click))))
  }

  function withUnsaved(state: State): State {
    return [...unsaved].filter(([, tick]) => tick.day === day).reduce((shown, [name, { isDone }]) => withTaskDone(shown, day, name, isDone), state)
  }

  return { setDone, withUnsaved, error: failure?.error }
}

export function useDismissTasksRemovedMutation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => RemindersService.DismissTasksRemoved(),
    onSuccess: () => refreshState(qc),
  })
}

export function useSendTestReminderMutation() {
  return useMutation({ mutationFn: () => RemindersService.SendTest() })
}

export function useOpenRemindersEditorMutation() {
  return useMutation({ mutationFn: () => RemindersService.OpenEditor() })
}

export function useOpenReleasesMutation() {
  return useMutation({ mutationFn: () => RemindersService.OpenReleases() })
}

export function noteRemindersDialogCancelled(detail: string) {
  void RemindersService.NoteDialogCancelled(detail)
}
