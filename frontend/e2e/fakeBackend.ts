import { type Page, type Route } from "@playwright/test"

import { Group, Kind, Option, Selection, Sound } from "@bindings/alertsound"
import { Account, LoginInfo, QRStart, QRState, QRStatus } from "@bindings/beanfun"
import { GameCheck, GamePathInfo, GamePathSource, GameState, LaunchResult } from "@bindings/launcher"
import { Status as ServerStatus } from "@bindings/maple"
import {
  Channel,
  CheckResult,
  Counts,
  Discord,
  Event as ReminderEvent,
  EventDate,
  ListKind,
  Overview,
  PreviewEntry,
  PreviewKind,
  State,
  TaskOwner,
  Tasks,
} from "@bindings/reminders"
import { Status as SettingsStatus } from "@bindings/settings"

import reminderDays from "@/test/reminderDays.json" with { type: "json" }
import reminderJanuaryDays from "@/test/reminderJanuaryDays.json" with { type: "json" }
import { januaryWithNextParty, type NextPartyDay } from "@/test/reminderJanuaryNextParty"
import reminderPeriodDays from "@/test/reminderPeriodDays.json" with { type: "json" }

import { methodById } from "./bindingIds"
import { qrImage } from "./qrImage"

export type Handler = (...args: unknown[]) => unknown
export type Backend = Record<string, Handler>

export const NOW = new Date("2026-12-23T10:00:00+08:00")
export const GAME = "D:\\Games\\MapleStory\\MapleStory.exe"
export const never: Handler = () => new Promise(() => undefined)

export function failWith(message: string): Handler {
  return () => {
    throw new Error(message)
  }
}

export function login(id: string, label = `帳號 ${id}`): LoginInfo {
  return new LoginInfo({ id, label, name: "" })
}

export function gamePath(source: Partial<GamePathInfo> = {}): GamePathInfo {
  return new GamePathInfo({
    detected: GAME,
    effective: GAME,
    source: GamePathSource.GamePathRegistry,
    check: new GameCheck({ path: GAME, ok: true }),
    ...source,
  })
}

export function serverStatus(online: boolean): ServerStatus {
  return new ServerStatus({ online, lastChecked: NOW.toISOString(), checkedSince: NOW.toISOString() })
}

export function check(source: Partial<CheckResult> = {}): CheckResult {
  return new CheckResult({
    ok: true,
    channel: Channel.ChannelWindows,
    times: ["00:00", "20:00"],
    counts: new Counts({ items: 21, events: 1 }),
    preview: [new PreviewEntry({ date: "2026-12-23", time: "00:00", kind: PreviewKind.PreviewTasks, names: ["每日任務", "每週 Boss", "公會水道"] })],
    events: [
      new ReminderEvent({
        name: "星期天楓之谷",
        time: "00:00",
        dates: [
          new EventDate({ date: "2026-12-27", note: "咒文的痕跡強化費用 50% 折扣、發送挑戰者幸運箱 10 個（每個帳號 1 次）", lastDay: "2026-12-27" }),
          new EventDate({ date: "2027-01-03", note: "燃燒地圖最高第 15 階段", lastDay: "2027-01-03" }),
        ],
      }),
      new ReminderEvent({ name: "週末加碼", time: "20:00", dates: [new EventDate({ date: "2026-12-24", lastDay: "2026-12-26", until: "20:30" })] }),
    ],
    ...source,
  })
}

export function overview(source: Partial<Overview> = {}): Overview {
  return new Overview({ check: check(), tasks: new Tasks({ owner: TaskOwner.TasksNone }), ...source })
}

export const defaultList: Partial<State> = { hasFile: true, list: ListKind.ListDefault, updatedAt: "2026-12-23 08:10" }
export const customList: Partial<State> = {
  hasFile: true,
  list: ListKind.ListCustom,
  hasCustom: true,
  fileName: "my-reminders.json",
  chosenOn: "2026-12-18",
}

export function reminderDay(at: keyof typeof reminderDays, ticked: string[] = [], channel = Channel.ChannelOff): { now: Date; backend: Backend } {
  return dayWith(at, reminderDays[at], ticked, channel)
}

export function reminderJanuaryDay(at: keyof typeof reminderJanuaryDays): { now: Date; backend: Backend } {
  return dayWith(at, reminderJanuaryDays[at], [])
}

export function reminderJanuaryDayWithNextParty(at: NextPartyDay): { now: Date; backend: Backend } {
  return dayWith(at, januaryWithNextParty(at), [])
}

export function reminderPeriodDay(at: keyof typeof reminderPeriodDays): { now: Date; backend: Backend } {
  return dayWith(at, reminderPeriodDays[at], [])
}

function dayWith(at: string, source: object, ticked: string[], channel = Channel.ChannelOff): { now: Date; backend: Backend } {
  const day = at.slice(0, 10)
  const done = new Set(ticked)
  return {
    now: new Date(`${at.replace(" ", "T")}:00+08:00`),
    backend: {
      "reminders.State": () => new State({ ...defaultList, updatedAt: `${day} 08:10`, channel, doneOn: day, done: [...done] }),
      "reminders.SetTaskDone": (_day, name, isDone) => {
        if (isDone) done.add(String(name))
        else done.delete(String(name))
      },
      "reminders.Overview": () => overview({ check: CheckResult.createFrom({ ok: true, ...source }) }),
    },
  }
}

function builtin(label: string, group: Group): Option {
  return new Option({ sound: new Sound({ kind: Kind.KindBuiltin, name: label }), label, group })
}

const alarm = builtin("Alarm10", Group.GroupAlarm)

export function defaults(): Backend {
  return {
    "settings.Appearance": () => "",
    "settings.SetAppearance": () => null,
    "settings.Status": () => new SettingsStatus(),
    "beanfun.ListLogins": () => [login("a", "bf***01")],
    "beanfun.GetAccounts": () => [
      new Account({ sid: "T9test0000000001", ssn: "1", sname: "測試角色甲" }),
      new Account({ sid: "T9test0000000002", ssn: "2", sname: "測試角色乙" }),
    ],
    "beanfun.StartQRLogin": () => new QRStart({ bitmapBase64: qrImage, deeplink: "" }),
    "beanfun.QRStatusNow": () => new QRState({ status: QRStatus.QRStatusPending }),
    "beanfun.CancelQRLogin": () => null,
    "launcher.GamePath": () => gamePath(),
    "launcher.GetGameState": () => new GameState(),
    "launcher.LaunchAccount": () => new LaunchResult({ autoFilled: true }),
    "maple.ServerStatus": () => serverStatus(true),
    "alertsound.Selected": () => new Selection({ sound: alarm.sound }),
    "alertsound.Options": () => [
      new Option({ sound: new Sound({ kind: Kind.KindNone }), label: "無聲", group: Group.GroupNone }),
      builtin("Windows Notify", Group.GroupWindows),
      alarm,
      builtin("Ring05", Group.GroupRing),
      new Option({ sound: new Sound({ kind: Kind.KindCustom, path: "D:\\Sounds\\old.wav" }), label: "old.wav", group: Group.GroupCustom, missing: true }),
    ],
    "alertsound.NoteDialogCancelled": () => null,
    "reminders.State": () => new State(defaultList),
    "reminders.Overview": () => overview(),
    "reminders.Discord": () => new Discord(),
    "reminders.NoteDialogCancelled": () => null,
  }
}

const CALL_OBJECT = 0
const DIALOG_OBJECT = 5

interface RuntimeRequest {
  object: number
  args?: { methodID?: number; args?: unknown[] }
}

async function reply(route: Route, handler: Handler, args: unknown[]) {
  try {
    await route.fulfill({ json: (await handler(...args)) ?? null })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await route.fulfill({ status: 422, json: { kind: "RuntimeError", message } })
  }
}

export async function serveBackend(page: Page, backend: Backend, problems: string[]) {
  const calls: string[] = []
  await page.route("**/wails/runtime", async (route) => {
    const request: RuntimeRequest = route.request().postDataJSON()
    if (request.object === DIALOG_OBJECT) return reply(route, backend["dialog.OpenFile"] ?? (() => ""), [])
    if (request.object !== CALL_OBJECT) return route.fulfill({ json: null })
    const id = String(request.args?.methodID)
    const method = methodById.get(id) ?? id
    calls.push(method)
    const handler = backend[method]
    if (!handler) {
      problems.push(`沒有假資料的後端功能：${method}`)
      return route.fulfill({ status: 422, json: { kind: "RuntimeError", message: `no fake for ${method}` } })
    }
    return reply(route, handler, request.args?.args ?? [])
  })
  return calls
}
