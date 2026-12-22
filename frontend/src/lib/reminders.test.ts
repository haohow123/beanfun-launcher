import { describe, expect, it } from "vitest"

import { Channel, CheckResult, Counts, Event, EventDate, PreviewEntry, PreviewKind, State, TestResult } from "@bindings/reminders"
import { cardSummary, dayLabel, dayOf, dayTag, fileSummary, testFailureText } from "@/lib/reminders"

const noon = new Date(2026, 11, 14, 12, 0).getTime()

function tasks(date: string, ...names: string[]) {
  return new PreviewEntry({ date, time: "00:00", kind: PreviewKind.PreviewTasks, names })
}

function notices(date: string, time: string, ...names: string[]) {
  return new PreviewEntry({ date, time, kind: PreviewKind.PreviewNotices, names })
}

function event(name: string, time: string, ...dates: string[]) {
  return new Event({ name, time, dates: dates.map((date) => new EventDate({ date, note: "" })) })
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

describe("首頁卡片的文字", () => {
  it("今天有待辦，也有還沒到時間的活動和通知，依時間排", () => {
    const got = cardSummary(
      check({
        preview: [tasks("2026-12-14", "每日任務", "冬季活動"), notices("2026-12-14", "18:00", "加碼開始")],
        events: [event("Happy Day", "20:00", "2026-12-14", "2026-12-21")],
      }),
      noon,
    )
    expect(got).toEqual({ title: "今天 2 個待辦・還有 1 個活動、1 個通知", detail: "每日任務・冬季活動・18:00 加碼開始・20:00 Happy Day" })
  })

  it("今天只有待辦", () => {
    expect(cardSummary(check({ preview: [tasks("2026-12-14", "每日任務")] }), noon)).toEqual({ title: "今天 1 個待辦", detail: "每日任務" })
  })

  it("今天只有活動", () => {
    const got = cardSummary(check({ events: [event("Happy Day", "20:00", "2026-12-14")] }), noon)
    expect(got).toEqual({ title: "今天還有 1 個活動", detail: "20:00 Happy Day" })
  })

  it("今天的活動時間已過，改說下一個", () => {
    const got = cardSummary(check({ preview: [tasks("2026-12-15", "a", "b")], events: [event("Happy Day", "10:00", "2026-12-14", "2026-12-21")] }), noon)
    expect(got).toEqual({ title: "今天的提醒都發完了", detail: "下一個：明天 00:00 待辦投票（2 項）" })
  })

  it("沒有 webhook 時不說投票，後天以後寫日期", () => {
    const got = cardSummary(check({ channel: Channel.ChannelWindows, preview: [tasks("2026-12-17", "a")] }), noon)
    expect(got.detail).toBe("下一個：12/17（四） 00:00 待辦（1 項）")
  })

  it("這週都沒有", () => {
    expect(cardSummary(check({}), noon).title).toBe("接下來 7 天沒有會發的提醒")
  })
})

describe("設定檔摘要", () => {
  const state = new State({ hasFile: true, chosenOn: "2026-12-14" })

  it("有總數、管道和選取日期", () => {
    expect(fileSummary(state, check({ counts: new Counts({ items: 12, events: 2 }) })).join("・")).toBe("12 個提醒・2 個活動・發到 Discord・12/14 選取")
  })

  it("沒有 webhook", () => {
    expect(fileSummary(state, check({ channel: Channel.ChannelWindows, counts: new Counts({ items: 1 }) })).join("・")).toBe(
      "1 個提醒・0 個活動・沒有 webhook（Windows 通知）・12/14 選取",
    )
  })

  it("還沒讀到檢查結果時只寫選取日期", () => {
    expect(fileSummary(state, undefined).join("・")).toBe("12/14 選取")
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
