import {
  Channel,
  ListKind,
  PreviewKind,
  type CheckResult,
  type Event as ReminderEvent,
  type PreviewEntry,
  type Overview,
  type State,
  type TestResult,
} from "@bindings/reminders"

import { friendlyError } from "@/lib/errors"
import { type SectionValue, warning } from "@/lib/sectionValue"

const TEST_FAILURES: Readonly<Record<string, string>> = {
  webhook_gone: "Discord 找不到這個 webhook，可能已經被刪除。換一個 webhook，再重新套用設定。",
  rate_limited: "Discord 暫時限制發送，過一分鐘再試。",
  server_error: "Discord 暫時有問題，稍後再試。",
  network: "連不上 Discord，檢查網路後再試。",
  toast_failed: "Windows 通知跳不出來，檢查 Windows 的通知設定。",
  no_config: "讀不到設定。檢查設定後重新套用。",
  other: "沒有送出，原因不明。",
}

const WEEKDAYS = "日一二三四五六"

function parseDay(day: string): Date {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number)
  return new Date(year, month - 1, date)
}

function pad(n: number): string {
  return String(n).padStart(2, "0")
}

export function dayOf(at: number): string {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function clockOf(at: number): string {
  const d = new Date(at)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function shortDate(day: string): string {
  const d = parseDay(day)
  return `${d.getMonth() + 1}/${pad(d.getDate())}`
}

export function dayLabel(day: string): string {
  return `${shortDate(day)}（${WEEKDAYS[parseDay(day).getDay()]}）`
}

export function dayTag(day: string, today: string): "今天" | "明天" | undefined {
  if (day === today) return "今天"
  const next = parseDay(today)
  next.setDate(next.getDate() + 1)
  if (day === dayOf(next.getTime())) return "明天"
  return undefined
}

export function isEmptyWeek(check: CheckResult): boolean {
  return check.preview.length === 0 && check.events.length === 0
}

export function groupByDay(preview: PreviewEntry[]): { day: string; entries: PreviewEntry[] }[] {
  const days = [...new Set(preview.map((entry) => entry.date))]
  return days.map((day) => ({ day, entries: preview.filter((entry) => entry.date === day) }))
}

export function pollName(channel: Channel): string {
  return channel === Channel.ChannelDiscord ? "待辦投票" : "待辦"
}

const CHANNEL_NAMES: Readonly<Record<string, string>> = {
  [Channel.ChannelOff]: "不提醒",
  [Channel.ChannelWindows]: "跳 Windows 通知",
  [Channel.ChannelDiscord]: "發到 Discord",
}

const CHANNEL_VALUES: Readonly<Record<string, string>> = {
  [Channel.ChannelOff]: "不提醒",
  [Channel.ChannelWindows]: "Windows 通知",
  [Channel.ChannelDiscord]: "Discord",
}

export function needsWebhook(state: State): boolean {
  return state.channel === Channel.ChannelDiscord && !state.hasWebhook
}

export function isSending(state: State): boolean {
  return state.channel !== Channel.ChannelOff && !needsWebhook(state)
}

export const MISSING_FILE_TEXT = "launcher 存的自訂清單不見了，請重新選擇，或改用預設清單。"

export const NOT_DOWNLOADED_TEXT = "還沒下載到清單"

export function usesDefaultList(state: State): boolean {
  return state.list === ListKind.ListDefault
}

export function isFileMissing(state: State): boolean {
  return !state.hasFile && state.list === ListKind.ListCustom
}

export function hasNoList(state: State): boolean {
  return !state.hasFile && !usesDefaultList(state) && !isFileMissing(state)
}

const STALE_AFTER_DAYS = 2

function isOutOfDate(state: State, at: number): boolean {
  if (!usesDefaultList(state)) return false
  const oldest = new Date(at)
  oldest.setDate(oldest.getDate() - STALE_AFTER_DAYS)
  return state.updatedAt.slice(0, 10) < dayOf(oldest.getTime())
}

export function remindersValue(state: State | undefined, overview: Overview | undefined, hasFailed: boolean, at = Date.now()): SectionValue {
  if (!state) return hasFailed ? warning("讀不到設定") : { text: "讀取中…" }
  if (isFileMissing(state)) return warning("自訂清單不見了")
  if (hasNoList(state)) return { text: "還沒有清單" }
  if (!state.hasFile) return warning(NOT_DOWNLOADED_TEXT)
  if (overview?.check.ok === false) return warning("清單有問題")
  if (!overview) return hasFailed ? warning("讀不到設定") : { text: "讀取中…" }
  if (needsWebhook(state)) return warning("還沒填 webhook")
  if (isOutOfDate(state, at)) return warning("清單沒更新")
  return { text: `${usesDefaultList(state) ? "預設清單" : "自訂清單"}・${CHANNEL_VALUES[state.channel] ?? ""}` }
}

function dateInUse(state: State): string {
  return usesDefaultList(state) ? state.updatedAt : state.chosenOn
}

function whenText(stamp: string, today: string): string {
  const [day = "", clock = ""] = stamp.split(" ")
  return day === today ? `今天 ${clock}`.trim() : shortDate(day)
}

function listDate(state: State, today: string): string[] {
  const stamp = dateInUse(state)
  if (!stamp) return []
  const when = whenText(stamp, today)
  return [`${when}${when === "今天" ? "" : " "}${usesDefaultList(state) ? "更新" : "選取"}`]
}

const NOT_UPDATED_TEXT = "活動不會自動更新"

export function listSummary(state: State, check: CheckResult | undefined, today: string): string[] {
  if (!usesDefaultList(state)) return [state.fileName || "reminders.json", ...listDate(state, today), NOT_UPDATED_TEXT]
  if (!state.hasFile) return [NOT_DOWNLOADED_TEXT]
  const counts = check?.ok && check.counts ? [`${check.counts.items} 個待辦`, `${check.counts.events} 個活動`] : []
  return [...listDate(state, today), ...counts]
}

export function statusParts(state: State, today: string, hasOtherTasks: boolean): string[] {
  const isLeftToOthers = hasOtherTasks && state.channel !== Channel.ChannelOff
  const channel = isLeftToOthers ? "由其他排程提醒" : (CHANNEL_NAMES[state.channel] ?? "")
  if (usesDefaultList(state)) return ["預設清單", ...listDate(state, today), channel]
  return [`自訂清單 ${state.fileName}`.trim(), ...listDate(state, today), NOT_UPDATED_TEXT, channel]
}

export function updateFailureText(state: State, today: string): string | undefined {
  if (!state.updateError) return undefined
  const reason = friendlyError(new Error(state.updateError))
  if (!state.hasFile || !state.updatedAt) return `沒有下載成功：${reason}。`
  const when = whenText(state.updatedAt, today)
  if (when.startsWith("今天")) return `清單是${when} 的，這次沒更新成功：${reason}。`
  return `清單是 ${when} 的，今天沒更新成功：${reason}。`
}

export function refusedText(state: State, today: string): string | undefined {
  if (state.refused.length === 0) return undefined
  if (!state.hasFile) return `自訂清單有 ${state.refused.length} 個問題，沒有套用`
  return `新選的檔案有 ${state.refused.length} 個問題，仍使用 ${whenText(dateInUse(state), today)} 的清單。`
}

export function testFailureText(result: TestResult): string {
  const known = TEST_FAILURES[result.reason]
  if (!known || result.reason === "other") return TEST_FAILURES.other ?? ""
  return `沒有送出：${known}`
}

interface Upcoming {
  day: string
  time: string
  text: string
}

function upcomingEvents(events: ReminderEvent[], today: string, clock: string): Upcoming[] {
  return events.flatMap((event) =>
    event.dates.filter(({ date }) => date > today || event.time > clock).map(({ date }) => ({ day: date, time: event.time, text: event.name })),
  )
}

function byTime(a: Upcoming, b: Upcoming): number {
  return `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`)
}

function todayTitle(tasks: number, events: number, notices: number): string {
  const rest: string[] = []
  if (events > 0) rest.push(`${events} 個活動`)
  if (notices > 0) rest.push(`${notices} 個通知`)
  if (tasks === 0) return `今天還有 ${rest.join("、")}`
  if (rest.length === 0) return `今天 ${tasks} 個待辦`
  return `今天 ${tasks} 個待辦・還有 ${rest.join("、")}`
}

export function cardSummary(check: CheckResult, channel: Channel, at: number): { title: string; detail: string } {
  const today = dayOf(at)
  const isTasks = (entry: PreviewEntry) => entry.kind === PreviewKind.PreviewTasks
  const events = upcomingEvents(check.events, today, clockOf(at))
  const notices = check.preview
    .filter((entry) => !isTasks(entry))
    .flatMap((entry) => entry.names.map((name) => ({ day: entry.date, time: entry.time, text: name })))
  const taskNames = check.preview.filter((entry) => isTasks(entry) && entry.date === today).flatMap((entry) => entry.names)
  const eventsToday = events.filter(({ day }) => day === today)
  const noticesToday = notices.filter(({ day }) => day === today)

  if (taskNames.length + eventsToday.length + noticesToday.length > 0) {
    const timed = [...eventsToday, ...noticesToday].toSorted(byTime).map(({ time, text }) => `${time} ${text}`)
    return {
      title: todayTitle(taskNames.length, eventsToday.length, noticesToday.length),
      detail: [...taskNames, ...timed].join("・"),
    }
  }

  const polls = check.preview
    .filter((entry) => isTasks(entry))
    .map((entry) => ({ day: entry.date, time: entry.time, text: `${pollName(channel)}（${entry.names.length} 項）` }))
  const next = [...polls, ...events, ...notices].toSorted(byTime)[0]
  if (!next) return { title: "接下來 7 天沒有提醒", detail: "點開看怎麼新增" }
  return { title: "今天沒有提醒了", detail: `下一個：${dayTag(next.day, today) ?? dayLabel(next.day)} ${next.time} ${next.text}` }
}
