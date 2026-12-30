import { describe, expect, it } from "vitest"

import { Channel, CheckResult, Counts, Event, EventDate, ListKind, PreviewEntry, PreviewKind, State, TestResult } from "@bindings/reminders"
import {
  activityBoxes,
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
import reminderDaysAnswers from "@/test/reminderDaysAnswers.json" with { type: "json" }
import reminderPeriodDays from "@/test/reminderPeriodDays.json" with { type: "json" }
import reminderPeriodDaysAnswers from "@/test/reminderPeriodDaysAnswers.json" with { type: "json" }

const today = "2026-12-14"

function tasks(date: string, ...names: string[]) {
  return new PreviewEntry({ date, time: "00:00", kind: PreviewKind.PreviewTasks, names })
}

function period(name: string, time: string, date: string, lastDay: string, until = "", note = "") {
  return new Event({ name, time, dates: [new EventDate({ date, note, lastDay, until })] })
}

function event(name: string, time: string, ...dates: string[]) {
  return new Event({ name, time, dates: dates.map((date) => new EventDate({ date, note: "", lastDay: date })) })
}

function noted(name: string, date: string, note: string, time = "00:00") {
  return period(name, time, date, date, "", note)
}

function shown(boxes: { name: string; rows: { label: string; time: string; text: string }[] }[]) {
  return boxes.map(({ name, rows }) => [name, ...rows.map(({ label, time, text }) => `${label}|${time}|${text}`)])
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

  it("三段的內容跟網頁一樣", () => {
    expect({ todayTasks: tasksOn(result, day), ...activityBoxes(result, day), laterTasks: laterTasks(result, day) }).toEqual(answer)
  })
})

describe.each([
  ["2026-12-30 10:00", reminderDays, "今天 1 個活動、待辦 0/11", ["商人團物資支援II 維護後開始，到 1/26"], []],
  ["2027-01-02 10:00", reminderDays, "今天的待辦 0/2", [], ["明天 星期天楓之谷"]],
  ["2027-01-06 10:00", reminderDays, "今天的待辦 0/12", [], ["明天 羊群牧場、貝蘿娜搶先擊破"]],
  ["2027-01-12 10:00", reminderDays, "今天 3 個活動、待辦 0/2", ["貝蘿娜搶先擊破 最後一天", "幽靈衝擊波 最後一天", "動量通行證 第1波最後一天"], []],
  ["2026-12-31 10:00", reminderPeriodDays, "今天 1 個活動、待辦 0/7", ["狂信者的資格（貝蘿娜） 開始，到 1/26（二）"], []],
  ["2027-01-01 12:00", reminderPeriodDays, "今天 1 個活動、待辦 0/3", ["18:00 兔兔樂園 到 1/03（日）20:30"], []],
  ["2027-01-01 19:00", reminderPeriodDays, "今天 1 個活動、待辦 0/3", ["18:00 兔兔樂園 到 1/03（日）20:30"], []],
  ["2027-01-02 10:00", reminderPeriodDays, "今天 1 個活動、待辦 0/2", ["兔兔樂園 進行中，到 1/03（日）20:30"], []],
  ["2027-01-03 21:00", reminderPeriodDays, "今天 2 個活動、待辦 0/3", ["兔兔樂園 進行中，到今天 20:30", expect.stringMatching(/^星期天楓之谷 燃燒地圖/)], []],
] as const)("標準答案那幾天的首頁卡片：%s", (at, days, title, before, after) => {
  it("標題、今天的活動、待辦、下一個有活動的日子", () => {
    const day = at.slice(0, 10)
    const result = CheckResult.createFrom({ ok: true, ...(days as Record<string, object>)[at] })
    expect(cardSummary(result, undefined, day)).toEqual({ title, lines: [...before, tasksOn(result, day).join("・"), ...after] })
  })
})

describe("一個活動一格", () => {
  it("第 14 天在兩週內，第 15 天不在", () => {
    const boxes = activityBoxes(check({ events: [event("a", "00:00", "2026-12-27", "2026-12-28")] }), today)
    expect(shown(boxes.within)).toEqual([["a", "12/27（日）||"]])
    expect(shown(boxes.all)).toEqual([["a", "12/27（日）||", "12/28（一）||"]])
    expect(boxes.hasBeyond).toBe(true)
  })

  it("格子照第一列的日期和時間排，一樣的照清單的順序", () => {
    const events = [
      event("晚", "20:00", today),
      event("甲", "00:00", today),
      event("明天的", "00:00", "2026-12-15"),
      event("乙", "00:00", today),
      event("早", "09:00", today),
    ]
    expect(activityBoxes(check({ events }), today).within.map(({ name }) => name)).toEqual(["甲", "乙", "早", "晚", "明天的"])
  })

  it.each([
    ["今天開始，有時間", period("a", "18:00", today, "2026-12-16", "20:30"), ["今天|18:00|到 12/16（三）20:30"]],
    ["之後開始，00:00 不寫時間", period("a", "00:00", "2026-12-15", "2026-12-17"), ["明天||開始，到 12/17（四）"]],
    ["只有一天", period("a", "00:00", today, today), ["今天||"]],
    ["只有一天但有結束時間", period("a", "18:00", today, today, "20:30"), ["今天|18:00|到 20:30"]],
    ["已經開始，還沒到最後一天", period("a", "18:00", "2026-12-13", "2026-12-15", "20:30"), ["今天||進行中，到 12/15（二）20:30"]],
    ["已經開始，今天最後一天", period("a", "18:00", "2026-12-12", today, "20:30"), ["今天||進行中，到今天 20:30"]],
    ["已經開始，今天最後一天，沒有結束時間", period("a", "00:00", "2026-12-12", today), ["今天||今天最後一天"]],
    ["剛好 7 天算 7 天以內", period("a", "00:00", "2026-12-10", "2026-12-16"), ["今天||進行中，到 12/16（三）"]],
    ["8 天，已經開始，只有最後一天那列", period("a", "00:00", "2026-12-10", "2026-12-17"), ["12/17（四）||最後一天"]],
    [
      "超過 7 天，還沒開始，兩列",
      period("a", "00:00", "2026-12-15", "2027-01-26", "20:30"),
      ["明天||開始，到 1/26（二）20:30", "1/26（二）||最後一天，到 20:30"],
    ],
    ["超過 7 天，今天是最後一天", period("a", "00:00", "2026-11-01", today), ["今天||最後一天"]],
  ])("%s", (_, source, rows) => {
    expect(shown(activityBoxes(check({ events: [source] }), today).all)).toEqual([["a", ...rows]])
  })

  it("說明接在這一次第一個列出來的那一列後面", () => {
    const events = [
      period("還沒開始", "00:00", "2026-12-15", "2027-01-26", "", "先領獎勵"),
      period("已經開始", "00:00", "2026-12-02", "2027-02-23", "", "硬幣花完"),
    ]
    expect(shown(activityBoxes(check({ events }), today).all)).toEqual([
      ["還沒開始", "明天||開始，到 1/26（二）；先領獎勵", "1/26（二）||最後一天"],
      ["已經開始", "2/23（二）||最後一天；硬幣花完"],
    ])
  })

  it("一個活動的好幾次都在同一格", () => {
    const rabbit = new Event({
      name: "兔兔樂園",
      time: "18:00",
      dates: [
        new EventDate({ date: "2026-12-13", note: "", lastDay: "2026-12-15", until: "20:30" }),
        new EventDate({ date: "2026-12-27", note: "", lastDay: "2026-12-29", until: "20:30" }),
      ],
    })
    expect(shown(activityBoxes(check({ events: [rabbit] }), today).within)).toEqual([
      ["兔兔樂園", "今天||進行中，到 12/15（二）20:30", "12/27（日）|18:00|到 12/29（二）20:30"],
    ])
  })

  it("兩週內沒有任何一列的格子，按看全部才有", () => {
    const boxes = activityBoxes(check({ events: [event("a", "00:00", "2027-02-01")] }), today)
    expect(boxes.within).toEqual([])
    expect(boxes.all).toHaveLength(1)
    expect(boxes.hasBeyond).toBe(true)
  })

  it("都在兩週內就沒有更遠的", () => {
    expect(activityBoxes(check({ events: [event("a", "00:00", today)] }), today).hasBeyond).toBe(false)
  })

  it("已經結束的那一次不列出來", () => {
    const boxes = activityBoxes(check({ events: [event("羊群牧場", "00:00", "2026-12-13", today), event("結束了", "00:00", "2026-12-13")] }), today)
    expect(shown(boxes.all)).toEqual([["羊群牧場", "今天||"]])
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

describe("首頁卡片的文字", () => {
  it("今天有列的活動一個一個算，不是 00:00 的前面寫時間", () => {
    const result = check({
      preview: [tasks(today, "每日任務", "冬季活動")],
      events: [event("Happy Day", "09:00", today, "2026-12-21"), period("兔兔樂園", "18:00", "2026-12-13", "2026-12-15", "20:30")],
    })
    expect(cardSummary(result, undefined, today)).toEqual({
      title: "今天 2 個活動、待辦 0/2",
      lines: ["兔兔樂園 進行中，到 12/15（二）20:30", "09:00 Happy Day", "每日任務・冬季活動"],
    })
  })

  it("超過 7 天的活動中間的日子不算今天的活動", () => {
    const events = [period("挑戰者S4", "00:00", "2026-12-02", "2026-12-20")]
    expect(cardSummary(check({ events }), undefined, today)).toEqual({ title: "今天沒有活動和待辦", lines: ["12/20（日） 挑戰者S4"] })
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
