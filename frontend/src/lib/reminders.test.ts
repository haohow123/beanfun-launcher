import { describe, expect, it } from "vitest"

import { Channel, CheckResult, Counts, Event, EventDate, ListKind, PreviewEntry, PreviewKind, State, TestResult } from "@bindings/reminders"
import { cardSummary as summarize, dayLabel, dayOf, dayTag, listSummary, refusedText, statusParts, testFailureText, updateFailureText } from "@/lib/reminders"

function cardSummary(result: CheckResult, at: number, channel = Channel.ChannelDiscord) {
  return summarize(result, channel, at)
}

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
    expect(got).toEqual({ title: "今天沒有提醒了", detail: "下一個：明天 00:00 待辦投票（2 項）" })
  })

  it("沒有 webhook 時不說投票，後天以後寫日期", () => {
    const got = cardSummary(check({ preview: [tasks("2026-12-17", "a")] }), noon, Channel.ChannelWindows)
    expect(got.detail).toBe("下一個：12/17（四） 00:00 待辦（1 項）")
  })

  it("這週都沒有", () => {
    expect(cardSummary(check({}), noon).title).toBe("接下來 7 天沒有提醒")
  })
})

describe("清單的狀態", () => {
  const today = "2026-12-22"
  const preset = new State({ hasFile: true, list: ListKind.ListDefault, updatedAt: "2026-12-22 08:10", channel: Channel.ChannelWindows })
  const custom = new State({ hasFile: true, list: ListKind.ListCustom, fileName: "my.json", chosenOn: "2026-12-18" })
  const counted = check({ counts: new Counts({ items: 21, events: 3 }) })

  it("預設清單寫更新時間和總數", () => {
    expect(listSummary(preset, counted, today).join("・")).toBe("今天 08:10 更新・21 個待辦・3 個活動")
    expect(listSummary(preset, undefined, "2026-12-23").join("・")).toBe("12/22 更新")
  })

  it("自訂清單寫檔名，並說明活動不會自動更新", () => {
    expect(listSummary(custom, counted, today).join("・")).toBe("my.json・12/18 選取・活動不會自動更新")
    expect(listSummary(custom, counted, "2026-12-18").join("・")).toBe("my.json・今天選取・活動不會自動更新")
  })

  it("接下來 7 天的那一行寫清單和發到哪", () => {
    expect(statusParts(preset, today, false).join("・")).toBe("預設清單・今天 08:10 更新・跳 Windows 通知")
    expect(statusParts(preset, today, true).join("・")).toBe("預設清單・今天 08:10 更新・由其他排程提醒")
    expect(statusParts(custom, today, false).join("・")).toBe("自訂清單 my.json・12/18 選取・活動不會自動更新・不提醒")
    expect(statusParts(custom, today, true).join("・")).toBe("自訂清單 my.json・12/18 選取・活動不會自動更新・不提醒")
  })

  it.each([
    ["2026-12-20 23:00", "reminders: could not download the preset: timeout", "清單是 12/20 的，今天沒更新成功：連不上網路，或清單的網頁暫時有問題。"],
    [
      "2026-12-22 08:10",
      "reminders: the scripts refuse the new default list",
      "清單是今天 08:10 的，這次沒更新成功：新的清單這一版 launcher 用不了，更新 launcher 後再試。",
    ],
  ])("清單是 %s 的，更新失敗時寫原因", (updatedAt, updateError, text) => {
    expect(updateFailureText(Object.assign(new State(), preset, { updatedAt, updateError }), today)).toBe(text)
  })

  it("新選的檔案被拒絕時，寫仍使用哪一天的清單", () => {
    expect(refusedText(Object.assign(new State(), custom, { refused: ["a", "b"] }), today)).toBe("新選的檔案有 2 個問題，仍使用 12/18 的清單。")
    expect(refusedText(new State({ refused: ["a"] }), today)).toBe("自訂清單有 1 個問題，沒有套用")
    expect(refusedText(custom, today)).toBeUndefined()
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
