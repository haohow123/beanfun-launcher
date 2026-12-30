import { Channel, ListKind, PreviewKind, State, type CheckResult, type EventDate, type Overview, type TestResult } from "@bindings/reminders"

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

function addDays(day: string, count: number): string {
  const d = parseDay(day)
  d.setDate(d.getDate() + count)
  return dayOf(d.getTime())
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
  if (day === addDays(today, 1)) return "明天"
  return undefined
}

function dayName(day: string, today: string): string {
  return dayTag(day, today) ?? dayLabel(day)
}

export function hasNothingUpcoming(check: CheckResult): boolean {
  return check.preview.length === 0 && check.events.length === 0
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

export const NOTHING_UPCOMING_TEXT = "近期沒有提醒"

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

function whenText(stamp: string, today: string): string {
  const [day = "", clock = ""] = stamp.split(" ")
  return day === today ? `今天 ${clock}`.trim() : shortDate(day)
}

function listDate(state: State, today: string): string[] {
  const stamp = usesDefaultList(state) ? state.updatedAt : state.chosenOn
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

export function updateFailureText(state: State, today: string): string | undefined {
  if (!state.updateError) return undefined
  const reason = friendlyError(new Error(state.updateError))
  if (!state.hasFile || !state.updatedAt) return `沒有下載成功：${reason}。`
  const when = whenText(state.updatedAt, today)
  if (when.startsWith("今天")) return `清單是${when} 的，這次沒更新成功：${reason}。`
  return `清單是 ${when} 的，今天沒更新成功：${reason}。`
}

export function testFailureText(result: TestResult): string {
  const known = TEST_FAILURES[result.reason]
  if (!known || result.reason === "other") return TEST_FAILURES.other ?? ""
  return `沒有送出：${known}`
}

export function tasksOn(check: CheckResult, day: string): string[] {
  return check.preview.filter((entry) => entry.kind === PreviewKind.PreviewTasks && entry.date === day).flatMap((entry) => entry.names)
}

export interface TaskProgress {
  tasks: { name: string; isDone: boolean }[]
  left: string[]
  doneCount: number
}

export function taskProgress(check: CheckResult, ticks: Pick<State, "doneOn" | "done"> | undefined, today: string): TaskProgress {
  const done = new Set(ticks?.doneOn === today ? ticks.done : [])
  const tasks = tasksOn(check, today).map((name) => ({ name, isDone: done.has(name) }))
  const left = tasks.filter(({ isDone }) => !isDone).map(({ name }) => name)
  return { tasks, left, doneCount: tasks.length - left.length }
}

export function progressText({ tasks, doneCount }: TaskProgress): string {
  return `${doneCount}/${tasks.length}`
}

export function withTaskDone(state: State, day: string, name: string, isDone: boolean): State {
  const others = (state.doneOn === day ? state.done : []).filter((other) => other !== name)
  return Object.assign(new State(state), { doneOn: day, done: isDone ? [...others, name] : others })
}

export interface TaskDay {
  day: string
  label: string
  names: string[]
}

export function laterTasks(check: CheckResult, today: string): TaskDay[] {
  const days = [...new Set(check.preview.map((entry) => entry.date))].filter((day) => day > today)
  return days
    .map((day) => {
      const dayBefore = new Set(tasksOn(check, addDays(day, -1)))
      return { day, label: dayName(day, today), names: tasksOn(check, day).filter((name) => !dayBefore.has(name)) }
    })
    .filter(({ names }) => names.length > 0)
}

export interface ActivityRow {
  day: string
  label: string
  time: string
  text: string
}

export interface ActivityBox {
  name: string
  rows: ActivityRow[]
}

const IN_PROGRESS_ROW_MAX_DAYS = 7
const LAST_DAY_OFFSET = 13

function joinText(separator: string, ...parts: string[]): string {
  return parts.filter(Boolean).join(separator)
}

function occurrenceRows({ date, note, lastDay, until }: EventDate, eventTime: string, today: string): ActivityRow[] {
  const time = eventTime === "00:00" ? "" : eventTime
  const isLong = lastDay > addDays(date, IN_PROGRESS_ROW_MAX_DAYS - 1)
  const untilText = until && `到 ${until}`
  const periodText = lastDay === date ? untilText : `到 ${dayLabel(lastDay)}${until}`
  const row = (day: string, text: string, shownTime = ""): ActivityRow => ({ day, label: dayName(day, today), time: shownTime, text })
  const rows: ActivityRow[] = []

  if (date >= today) rows.push(row(date, periodText && !time ? `開始，${periodText}` : periodText, time))
  else if (!isLong && lastDay === today) rows.push(row(today, until ? `進行中，到今天 ${until}` : "今天最後一天"))
  else if (!isLong) rows.push(row(today, `進行中，${periodText}`))
  if (isLong) rows.push(row(lastDay, joinText("，", "最後一天", untilText)))

  return rows.map((shown, index) => (index === 0 ? { ...shown, text: joinText("；", shown.text, note) } : shown))
}

function firstRowOrder({ rows: [a] }: ActivityBox, { rows: [b] }: ActivityBox): number {
  return `${a?.day} ${a?.time}`.localeCompare(`${b?.day} ${b?.time}`)
}

export function activityBoxes(check: CheckResult, today: string): { within: ActivityBox[]; all: ActivityBox[]; hasBeyond: boolean } {
  const lastShownDay = addDays(today, LAST_DAY_OFFSET)
  const isWithin = ({ day }: ActivityRow) => day <= lastShownDay
  const hasRows = ({ rows }: ActivityBox) => rows.length > 0
  const all = check.events
    .map(({ name, time, dates }) => ({ name, rows: dates.filter(({ lastDay }) => lastDay >= today).flatMap((date) => occurrenceRows(date, time, today)) }))
    .filter(hasRows)
    .toSorted(firstRowOrder)
  return {
    within: all.map(({ name, rows }) => ({ name, rows: rows.filter(isWithin) })).filter(hasRows),
    all,
    hasBeyond: all.some(({ rows }) => !rows.every(isWithin)),
  }
}

function daysBetween(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000)
}

const LISTED_DAYS_LEFT = 7
const URGENT_DAYS_LEFT = 3

export type OngoingTone = "info" | "warning" | "strong" | "dim"

export interface OngoingActivity {
  name: string
  left: string
  tone: OngoingTone
  period: string
  note: string
  lastDay: string
  isListed: boolean
}

export interface UpcomingActivity {
  name: string
  text: string
  note: string
}

export interface UpcomingDay {
  day: string
  label: string
  activities: UpcomingActivity[]
}

function periodEnd(lastDay: string, until: string, from: string): string {
  if (lastDay === from) return until && `到 ${until}`
  return `到 ${dayLabel(lastDay)}${until}`
}

function ongoingActivity(name: string, { date, note, lastDay, until }: EventDate, today: string): OngoingActivity {
  const daysLeft = daysBetween(today, lastDay)
  const base = { name, period: periodEnd(lastDay, until, today), note, lastDay }
  if (date === today) return { ...base, left: "今天開始", tone: "info", isListed: true }
  if (daysLeft === 0) return { ...base, left: "今天結束", tone: "warning", isListed: true }
  if (daysLeft === 1) return { ...base, left: "明天結束", tone: "warning", isListed: true }
  const left = `剩 ${daysLeft} 天`
  if (daysLeft <= URGENT_DAYS_LEFT) return { ...base, left, tone: "warning", isListed: true }
  if (daysLeft <= LISTED_DAYS_LEFT) return { ...base, left, tone: "strong", isListed: true }
  return { ...base, left, tone: "dim", isListed: false }
}

function upcomingText(time: string, { date, lastDay, until }: EventDate): string {
  const start = time === "00:00" ? "開始" : `${time} 開始`
  if (lastDay === date && !until) return time === "00:00" ? "" : start
  return joinText("，", start, periodEnd(lastDay, until, date))
}

export interface Activities {
  ongoing: OngoingActivity[]
  soonestEnd: string
  within: UpcomingDay[]
  beyond: UpcomingDay[]
}

export function activities(check: CheckResult, today: string): Activities {
  const lastShownDay = addDays(today, LAST_DAY_OFFSET)
  const ongoing: OngoingActivity[] = []
  const upcoming: { day: string; time: string; activity: UpcomingActivity }[] = []
  for (const { name, time, dates } of check.events) {
    for (const occurrence of dates) {
      const { date, note, lastDay, until } = occurrence
      if (lastDay < today) continue
      const isSingleDay = lastDay === date && !until
      const startsLaterToday = date === today && (isSingleDay || time !== "00:00")
      if (date > today || startsLaterToday) upcoming.push({ day: date, time, activity: { name, text: upcomingText(time, occurrence), note } })
      else ongoing.push(ongoingActivity(name, occurrence, today))
    }
  }
  const byEnd = (a: OngoingActivity, b: OngoingActivity) => Number(b.isListed) - Number(a.isListed) || a.lastDay.localeCompare(b.lastDay)
  const days = [...new Set(upcoming.map(({ day }) => day))].toSorted().map((day) => ({
    day,
    label: dayName(day, today),
    activities: upcoming
      .filter((entry) => entry.day === day)
      .toSorted((a, b) => a.time.localeCompare(b.time))
      .map(({ activity }) => activity),
  }))
  return {
    ongoing: ongoing.toSorted(byEnd),
    soonestEnd: ongoing.map(({ lastDay }) => lastDay).toSorted()[0] ?? "",
    within: days.filter(({ day }) => day <= lastShownDay),
    beyond: days.filter(({ day }) => day > lastShownDay),
  }
}

const CARD_ACTIVITY_LINES = 3

function cardTitle(activityCount: number, progress: TaskProgress): string {
  const hasTasks = progress.tasks.length > 0
  const tasksText = progress.left.length > 0 ? `待辦 ${progressText(progress)}` : "待辦都完成了"
  if (activityCount > 0) return `今天 ${activityCount} 個活動${hasTasks ? `、${tasksText}` : ""}`
  return hasTasks ? `今天的${tasksText}` : "今天沒有活動和待辦"
}

function nextActivityLine(boxes: ActivityBox[], today: string): string[] {
  const later = boxes.flatMap(({ name, rows }) => rows.filter(({ day }) => day > today).map((row) => ({ name, ...row })))
  const next = later.toSorted((a, b) => a.day.localeCompare(b.day))[0]
  if (!next) return []
  return [`${next.label} ${joinText("、", ...later.filter(({ day }) => day === next.day).map(({ name }) => name))}`]
}

export function cardSummary(check: CheckResult, ticks: Pick<State, "doneOn" | "done"> | undefined, today: string): { title: string; lines: string[] } {
  if (hasNothingUpcoming(check)) return { title: NOTHING_UPCOMING_TEXT, lines: ["點開看怎麼新增"] }
  const progress = taskProgress(check, ticks, today)
  const { within } = activityBoxes(check, today)
  const todayLines = within.flatMap(({ name, rows }) => rows.filter(({ day }) => day === today).map(({ time, text }) => joinText(" ", time, name, text)))
  return {
    title: cardTitle(todayLines.length, progress),
    lines: [
      ...todayLines.slice(0, CARD_ACTIVITY_LINES),
      ...(progress.left.length > 0 ? [progress.left.join("・")] : []),
      ...(todayLines.length > 0 ? [] : nextActivityLine(within, today)),
    ],
  }
}
