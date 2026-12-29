import { describe, expect, it } from "vitest"

import { Channel, CheckResult, Counts, Event, EventDate, ListKind, PreviewEntry, PreviewKind, State, TestResult } from "@bindings/reminders"
import {
  activityDays,
  cardSummary,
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

const today = "2026-12-14"

function tasks(date: string, ...names: string[]) {
  return new PreviewEntry({ date, time: "00:00", kind: PreviewKind.PreviewTasks, names })
}

function notices(date: string, time: string, ...names: string[]) {
  return new PreviewEntry({ date, time, kind: PreviewKind.PreviewNotices, names })
}

function event(name: string, time: string, ...dates: string[]) {
  return new Event({ name, time, dates: dates.map((date) => new EventDate({ date, note: "" })) })
}

function noted(name: string, date: string, note: string, time = "00:00") {
  return new Event({ name, time, dates: [new EventDate({ date, note })] })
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

const SUNDAY = "星期天楓之谷"

describe.each([
  {
    at: "2026-12-30 10:00",
    title: "今天 1 個活動、待辦 0/11",
    taskCount: 11,
    taskLine: 1,
    others: ["商人團物資支援II 維護後開始，到 1/26"],
    within: ["今天", "明天", "1/01（五）", "1/03（日）", "1/07（四）", "1/10（日）", "1/12（二）"],
    beyond: ["1/13（三）", "1/15（五）", "1/26（二）", "2/23（二）", "4/06（二）"],
  },
  {
    at: "2027-01-02 10:00",
    title: "今天的待辦 0/2",
    taskCount: 2,
    taskLine: 0,
    others: ["明天 星期天楓之谷"],
    within: ["明天", "1/07（四）", "1/10（日）", "1/12（二）", "1/13（三）", "1/15（五）"],
    beyond: ["1/26（二）", "2/23（二）", "4/06（二）"],
  },
  {
    at: "2027-01-03 10:00",
    title: "今天 1 個活動、待辦 0/3",
    taskCount: 3,
    taskLine: 1,
    others: [
      "星期天楓之谷 燃燒地圖最高第15階段／治癒速度提升／維持時間增加、[HEXA矩陣]主要屬性第5階段以上，主要屬性強化機率增加20%、發送挑戰者幸運箱10個(每個帳號1次)",
    ],
    within: ["今天", "1/07（四）", "1/10（日）", "1/12（二）", "1/13（三）", "1/15（五）"],
    beyond: ["1/26（二）", "2/23（二）", "4/06（二）"],
  },
  {
    at: "2027-01-06 10:00",
    title: "今天的待辦 0/12",
    taskCount: 12,
    taskLine: 0,
    others: ["明天 羊群牧場、貝蘿娜搶先擊破"],
    within: ["明天", "1/10（日）", "1/12（二）", "1/13（三）", "1/15（五）", "1/17（日）"],
    beyond: ["1/26（二）", "2/23（二）", "4/06（二）"],
  },
  {
    at: "2027-01-12 10:00",
    title: "今天 3 個活動、待辦 0/2",
    taskCount: 2,
    taskLine: 2,
    others: ["貝蘿娜搶先擊破、幽靈衝擊波 最後一天", "動量通行證 第1波最後一天"],
    within: ["今天", "明天", "1/15（五）", "1/17（日）", "1/24（日）"],
    beyond: ["1/26（二）", "2/23（二）", "4/06（二）"],
  },
] as const)("五天的標準答案：$at", ({ at, title, taskCount, taskLine, others, within, beyond }) => {
  const day = at.slice(0, 10)
  const result = CheckResult.createFrom({ ok: true, ...reminderDays[at] })

  it("首頁的標題和下面幾行", () => {
    const names = tasksOn(result, day)
    expect(names).toHaveLength(taskCount)
    expect(cardSummary(result, undefined, day)).toEqual({ title, lines: [...others.slice(0, taskLine), names.join("・"), ...others.slice(taskLine)] })
  })

  it("兩週內和更遠的日期", () => {
    const days = activityDays(result, day)
    expect(days.within.map(({ label }) => label)).toEqual(within)
    expect(days.beyond.map(({ label }) => label)).toEqual(beyond)
  })

  it("兩週內看得到兩個星期天楓之谷", () => {
    const sundays = activityDays(result, day).within.filter(({ lines }) => lines.some(({ names }) => names === SUNDAY))
    expect(sundays).toHaveLength(2)
  })
})

describe("一天一列的活動", () => {
  it("第 14 天在兩週內，第 15 天不在", () => {
    const days = activityDays(check({ events: [event("a", "00:00", "2026-12-27", "2026-12-28")] }), today)
    expect(days.within.map(({ day }) => day)).toEqual(["2026-12-27"])
    expect(days.beyond.map(({ day }) => day)).toEqual(["2026-12-28"])
  })

  it("時間和說明都一樣才併成一行，先照時間再照清單的順序", () => {
    const events = [
      noted("晚", today, "開始", "20:00"),
      noted("甲", today, "最後一天"),
      noted("乙", today, "開始"),
      noted("丙", today, "最後一天"),
      noted("早", today, "開始", "09:00"),
    ]
    expect(activityDays(check({ events }), today).within).toEqual([
      {
        day: today,
        label: "今天",
        isToday: true,
        lines: [
          { time: "", names: "甲、丙", note: "最後一天" },
          { time: "", names: "乙", note: "開始" },
          { time: "09:00", names: "早", note: "開始" },
          { time: "20:00", names: "晚", note: "開始" },
        ],
      },
    ])
  })

  it("今天和之後的通知當成那天的活動", () => {
    const result = check({ preview: [notices(today, "18:00", "兔兔樂園開始"), notices("2026-12-16", "00:00", "a", "b")] })
    expect(activityDays(result, today).within).toEqual([
      { day: today, label: "今天", isToday: true, lines: [{ time: "18:00", names: "兔兔樂園開始", note: "" }] },
      { day: "2026-12-16", label: "12/16（三）", isToday: false, lines: [{ time: "", names: "a、b", note: "" }] },
    ])
  })

  it("兩週內沒有，更遠才有", () => {
    const days = activityDays(check({ events: [event("a", "00:00", "2027-02-01")] }), today)
    expect(days.within).toEqual([])
    expect(days.beyond).toHaveLength(1)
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

  it("通知不算待辦", () => {
    const result = check({ preview: [notices(today, "18:00", "a"), notices("2026-12-15", "18:00", "b")] })
    expect(tasksOn(result, today)).toEqual([])
    expect(laterTasks(result, today)).toEqual([])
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

describe("首頁卡片的文字", () => {
  it("活動和通知一個一個算，不是 00:00 的前面寫時間", () => {
    const result = check({
      preview: [tasks(today, "每日任務", "冬季活動"), notices(today, "18:00", "加碼開始")],
      events: [event("Happy Day", "09:00", today, "2026-12-21")],
    })
    expect(cardSummary(result, undefined, today)).toEqual({
      title: "今天 2 個活動、待辦 0/2",
      lines: ["09:00 Happy Day", "18:00 加碼開始", "每日任務・冬季活動"],
    })
  })

  it("今天只有活動，最多寫三行", () => {
    const events = ["甲", "乙", "丙", "丁"].map((name) => noted(name, today, `${name}的說明`))
    expect(cardSummary(check({ events }), undefined, today)).toEqual({ title: "今天 4 個活動", lines: ["甲 甲的說明", "乙 乙的說明", "丙 丙的說明"] })
  })

  it("今天都沒有，寫兩週內下一個有活動的日子", () => {
    const events = [event("羊群牧場", "00:00", "2026-12-17"), noted("貝蘿娜搶先擊破", "2026-12-17", "19:00 開始"), event("更晚的", "00:00", "2026-12-18")]
    expect(cardSummary(check({ events }), undefined, today)).toEqual({ title: "今天沒有活動和待辦", lines: ["12/17（四） 羊群牧場、貝蘿娜搶先擊破"] })
  })

  it("更遠才有活動時，不寫下一個", () => {
    const events = [event("a", "00:00", "2026-12-28")]
    expect(cardSummary(check({ events }), undefined, today)).toEqual({ title: "今天沒有活動和待辦", lines: [] })
  })

  it("完全沒有", () => {
    expect(hasNothingUpcoming(check({}))).toBe(true)
    expect(cardSummary(check({}), undefined, today)).toEqual({ title: "近期沒有提醒", lines: ["點開看怎麼新增"] })
  })

  it.each([
    ["待辦", { preview: [tasks("2026-12-15", "a")] }],
    ["通知", { preview: [notices("2026-12-15", "18:00", "a")] }],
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
  const activity = noted("羊群牧場", today, "開始")
  const twoTasks = tasks(today, "每日任務", "週王")

  it.each([
    ["有活動，待辦還沒做完", [activity], ["週王"], "今天 1 個活動、待辦 1/2", ["羊群牧場 開始", "每日任務"]],
    ["有活動，一個都沒勾", [activity], [], "今天 1 個活動、待辦 0/2", ["羊群牧場 開始", "每日任務・週王"]],
    ["有活動，待辦都做完了", [activity], ["每日任務", "週王"], "今天 1 個活動、待辦都完成了", ["羊群牧場 開始"]],
    ["沒有活動，待辦還沒做完", [], ["每日任務"], "今天的待辦 1/2", ["週王"]],
    ["沒有活動，待辦都做完了", [], ["週王", "每日任務"], "今天的待辦都完成了", []],
  ])("%s", (_, events, done, title, lines) => {
    expect(cardSummary(check({ events, preview: [twoTasks] }), { doneOn: today, done }, today)).toEqual({ title, lines })
  })

  it("今天沒有待辦時，標題不寫進度", () => {
    expect(cardSummary(check({ events: [activity] }), { doneOn: today, done: ["週王"] }, today).title).toBe("今天 1 個活動")
  })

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

it("今天以前的活動日期不列出來", () => {
  const days = activityDays(check({ events: [event("羊群牧場", "00:00", "2026-12-13", today)] }), today)
  expect(days.within.map(({ day }) => day)).toEqual([today])
})
