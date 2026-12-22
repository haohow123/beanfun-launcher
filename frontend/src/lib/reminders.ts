import {
  Channel,
  PreviewKind,
  type CheckResult,
  type Event as ReminderEvent,
  type PreviewEntry,
  type Overview,
  type State,
  type TestResult,
} from "@bindings/reminders"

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

export const MISSING_FILE_TEXT = "launcher 存的設定檔複本不見了，請重新選擇，或使用預設清單。"

export function isFileMissing(state: State): boolean {
  return !state.hasFile && state.fileName !== ""
}

function sendingValue(state: State, overview: Overview | undefined, hasFailed: boolean): SectionValue {
  if (!overview) return hasFailed ? warning("讀不到設定") : { text: "讀取中…" }
  if (needsWebhook(state)) return warning("還沒填 webhook")
  return { text: `${state.preset ? "預設清單" : "自訂清單"}・${CHANNEL_VALUES[state.channel] ?? ""}` }
}

export function remindersValue(state: State | undefined, overview: Overview | undefined, hasFailed: boolean): SectionValue {
  if (!state) return hasFailed ? warning("讀不到設定") : { text: "讀取中…" }
  if (isFileMissing(state)) return warning("設定檔不見了")
  if (!state.hasFile) return { text: "還沒設定" }
  if (overview?.check.ok === false) return warning("設定檔有問題")
  return sendingValue(state, overview, hasFailed)
}

export function listName(state: State): string {
  return state.preset ? "預設清單" : state.fileName || "reminders.json"
}

function listDate(state: State): string[] {
  return state.chosenOn ? [`${shortDate(state.chosenOn)} ${state.preset ? "更新" : "選取"}`] : []
}

export function fileSummary(state: State, check: CheckResult | undefined): string[] {
  const counts = check?.ok && check.counts ? [`${check.counts.items} 個提醒`, `${check.counts.events} 個活動`] : []
  return [...counts, ...listDate(state)]
}

export function statusParts(state: State): string[] {
  return [listName(state), ...listDate(state), CHANNEL_NAMES[state.channel] ?? ""]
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
