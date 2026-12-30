import { describe, expect, it } from "vitest"

import { Channel, CheckResult, Counts, Event, EventDate, ListKind, PreviewEntry, PreviewKind, State, TestResult } from "@bindings/reminders"
import {
  dayLabel,
  dayOf,
  dayTag,
  hasNothingUpcoming,
  laterTasks,
  listSummary,
  taskProgress,
  tasksOn,
  testFailureText,
  updateFailureText,
  withTaskDone,
} from "@/lib/reminders"
import reminderDays from "@/test/reminderDays.json" with { type: "json" }
import reminderDaysAnswers from "@/test/reminderDaysAnswers.json" with { type: "json" }
import reminderPeriodDays from "@/test/reminderPeriodDays.json" with { type: "json" }
import reminderPeriodDaysAnswers from "@/test/reminderPeriodDaysAnswers.json" with { type: "json" }

const today = "2026-12-14"

function tasks(date: string, ...names: string[]) {
  return new PreviewEntry({ date, time: "00:00", kind: PreviewKind.PreviewTasks, names })
}

function event(name: string, time: string, ...dates: string[]) {
  return new Event({ name, time, dates: dates.map((date) => new EventDate({ date, note: "", lastDay: date })) })
}

function check(source: Partial<CheckResult>) {
  return new CheckResult({ ok: true, channel: Channel.ChannelDiscord, ...source })
}

describe("日期標示", () => {
  it("用本機日期", () => {
    expect(dayOf(new Date(2026, 0, 4, 0, 1).getTime())).toBe("2026-01-04")
  })

  it("附上星期", () => {
    expect(dayLabel("2026-12-22")).toBe("12/22（二）")
    expect(dayLabel("2027-01-04")).toBe("1/04（一）")
  })

  it("跨年、跨月也認得明天", () => {
    expect(dayTag("2026-12-31", "2026-12-31")).toBe("今天")
    expect(dayTag("2027-01-01", "2026-12-31")).toBe("明天")
    expect(dayTag("2027-01-02", "2026-12-31")).toBeUndefined()
  })
})

const standardDays = [
  ...Object.entries(reminderDays).map(([at, source]) => ({ at, name: at, source, answer: reminderDaysAnswers[at as keyof typeof reminderDaysAnswers] })),
  ...Object.entries(reminderPeriodDays).map(([at, source]) => ({
    at,
    name: `${at}（有期間的活動）`,
    source,
    answer: reminderPeriodDaysAnswers[at as keyof typeof reminderPeriodDaysAnswers],
  })),
]

describe.each(standardDays)("跟 reminders 網頁共用的標準答案：$name", ({ at, source, answer }) => {
  const day = at.slice(0, 10)
  const result = CheckResult.createFrom({ ok: true, ...source })

  it("今天的待辦和之後的待辦跟網頁一樣", () => {
    expect({ todayTasks: tasksOn(result, day), laterTasks: laterTasks(result, day) }).toEqual({ todayTasks: answer.todayTasks, laterTasks: answer.laterTasks })
  })
})

describe("之後的待辦", () => {
  it("連續幾天都有的只列第一次，沒有剩下的那天不列", () => {
    const preview = [
      tasks(today, "每日任務"),
      tasks("2026-12-15", "每日任務", "週王"),
      tasks("2026-12-16", "每日任務", "週王"),
      tasks("2026-12-17", "每日任務", "公會"),
    ]
    expect(laterTasks(check({ preview }), today)).toEqual([
      { day: "2026-12-15", label: "明天", names: ["週王"] },
      { day: "2026-12-17", label: "12/17（四）", names: ["公會"] },
    ])
  })

  it("中間隔一天沒有待辦，就再列一次", () => {
    const preview = [tasks("2026-12-15", "週王"), tasks("2026-12-17", "週王")]
    expect(laterTasks(check({ preview }), today).map(({ day }) => day)).toEqual(["2026-12-15", "2026-12-17"])
  })

  it("12/30 的資料，每天重複的只列第一次", () => {
    const result = CheckResult.createFrom({ ok: true, ...reminderDays["2026-12-30 10:00"] })
    expect(laterTasks(result, "2026-12-30").map(({ label, names }) => [label, ...names])).toEqual([
      ["明天", "接怪物公園每週", "點活動BUFF", "黑魔法師", "花完GamaPlay簽到幣", "里程早上0900過期", "本月Happy Day最後一天"],
      ["1/01（五）", "羊群牧場：收集羊毛球", "續神器/特殊核心/萌寵"],
      ["1/03（日）", "兔兔樂園今晚結算"],
      ["1/05（二）", "幸運箱/票卷商店方塊重置"],
    ])
  })
})

describe("近期沒有提醒", () => {
  it("完全沒有", () => {
    expect(hasNothingUpcoming(check({}))).toBe(true)
  })

  it.each([
    ["待辦", { preview: [tasks("2026-12-15", "a")] }],
    ["兩週後的活動", { events: [event("a", "00:00", "2027-02-01")] }],
  ])("只有之後的%s，不算完全沒有", (_, source) => {
    expect(hasNothingUpcoming(check(source))).toBe(false)
  })
})

describe("清單的狀態", () => {
  const updatedDay = "2026-12-22"
  const preset = new State({ hasFile: true, list: ListKind.ListDefault, updatedAt: "2026-12-22 08:10", channel: Channel.ChannelWindows })
  const custom = new State({ hasFile: true, list: ListKind.ListCustom, fileName: "my.json", chosenOn: "2026-12-18" })
  const counted = check({ counts: new Counts({ items: 21, events: 3 }) })

  it("預設清單寫更新時間和總數", () => {
    expect(listSummary(preset, counted, updatedDay).join("・")).toBe("今天 08:10 更新・21 個待辦・3 個活動")
    expect(listSummary(preset, undefined, "2026-12-23").join("・")).toBe("12/22 更新")
  })

  it("自訂清單寫檔名，並說明活動不會自動更新", () => {
    expect(listSummary(custom, counted, updatedDay).join("・")).toBe("my.json・12/18 選取・活動不會自動更新")
    expect(listSummary(custom, counted, "2026-12-18").join("・")).toBe("my.json・今天選取・活動不會自動更新")
  })

  it.each([
    ["2026-12-20 23:00", "reminders: could not download the preset: timeout", "清單是 12/20 的，今天沒更新成功：連不上網路，或清單的網頁暫時有問題。"],
    [
      "2026-12-22 08:10",
      "reminders: the scripts refuse the new default list",
      "清單是今天 08:10 的，這次沒更新成功：新的清單這一版 launcher 用不了，更新 launcher 後再試。",
    ],
  ])("清單是 %s 的，更新失敗時寫原因", (updatedAt, updateError, text) => {
    expect(updateFailureText(Object.assign(new State(), preset, { updatedAt, updateError }), updatedDay)).toBe(text)
  })
})

describe("測試失敗的說明", () => {
  it("已知的原因前面加上沒有送出", () => {
    expect(testFailureText(new TestResult({ reason: "rate_limited" }))).toBe("沒有送出：Discord 暫時限制發送，過一分鐘再試。")
  })

  it.each(["other", "", "brand_new"])("原因是「%s」時只說原因不明", (reason) => {
    expect(testFailureText(new TestResult({ reason }))).toBe("沒有送出，原因不明。")
  })
})

describe("今天的待辦勾了幾個", () => {
  const twoTasks = tasks(today, "每日任務", "週王")

  it("勾的日期是昨天，就當成都沒勾", () => {
    const progress = taskProgress(check({ preview: [twoTasks] }), { doneOn: "2026-12-13", done: ["每日任務", "週王"] }, today)
    expect(progress).toEqual({
      tasks: [
        { name: "每日任務", isDone: false },
        { name: "週王", isDone: false },
      ],
      left: ["每日任務", "週王"],
      doneCount: 0,
    })
  })

  it("清單沒有的名稱不算進度，位置照清單的順序", () => {
    const progress = taskProgress(check({ preview: [twoTasks] }), { doneOn: today, done: ["不見了", "週王"] }, today)
    expect(progress).toEqual({
      tasks: [
        { name: "每日任務", isDone: false },
        { name: "週王", isDone: true },
      ],
      left: ["每日任務"],
      doneCount: 1,
    })
  })

  it("還沒讀到設定時都當成沒勾", () => {
    expect(taskProgress(check({ preview: [twoTasks] }), undefined, today).doneCount).toBe(0)
  })
})

describe("先改畫面上的勾選", () => {
  const saved = new State({ doneOn: today, done: ["每日任務"] })

  it.each([
    ["勾一項", today, "週王", true, ["每日任務", "週王"]],
    ["重複勾只記一次", today, "每日任務", true, ["每日任務"]],
    ["取消", today, "每日任務", false, []],
    ["取消沒勾過的", today, "週王", false, ["每日任務"]],
    ["新的一天從空的開始", "2026-12-15", "週王", true, ["週王"]],
  ])("%s", (_, day, name, isDone, done) => {
    const next = withTaskDone(saved, day, name, isDone)
    expect({ doneOn: next.doneOn, done: next.done }).toEqual({ doneOn: day, done })
    expect(saved.done).toEqual(["每日任務"])
  })
})
