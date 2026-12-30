import { describe, expect, it } from "vitest"

import { CheckResult } from "@bindings/reminders"
import { activities } from "@/lib/reminders"
import january from "@/test/reminderJanuaryDays.json" with { type: "json" }
import { januaryWithNextParty, type NextPartyDay } from "@/test/reminderJanuaryNextParty"

type JanuaryDay = keyof typeof january

function on(day: string) {
  return activities(CheckResult.createFrom({ ok: true, ...january[`${day} 10:00` as JanuaryDay] }), day)
}

function ongoingRows(day: string) {
  return on(day).ongoing.map(({ left, tone, name, period, isListed }) => [left, tone, name, period, isListed])
}

function upcomingRows(days: ReturnType<typeof on>["within"]) {
  return days.map(({ label, activities: rows }) => [label, ...rows.map(({ name, text }) => (text ? `${name}｜${text}` : name))])
}

const AFTER_PARTY = [
  ["1/10（日）", "星期天楓之谷"],
  ["1/13（三）", "動量通行證第2波｜開始，到 2/23（二）", "角色轉移第1次｜開始，到 2/23（二）"],
]

describe("進行中的活動（預設清單，一月）", () => {
  it("12/31 只列今天開始的，其餘照最後一天由近到遠接在後面", () => {
    expect(ongoingRows("2026-12-31")).toEqual([
      ["今天開始", "info", "狂信者的資格（貝蘿娜）", "到 1/26（二）", true],
      ["剩 12 天", "dim", "幽靈衝擊波", "到 1/12（二）", false],
      ["剩 12 天", "dim", "動量通行證第1波", "到 1/12（二）", false],
      ["剩 26 天", "dim", "商人團物資II", "到 1/26（二）", false],
      ["剩 54 天", "dim", "終末任務", "到 2/23（二）", false],
      ["剩 96 天", "dim", "挑戰者S4", "到 4/06（二）", false],
    ])
  })

  it("1/01 沒展開時一列都沒有，說得出幾個和最快哪天結束", () => {
    const { ongoing, soonestEnd } = on("2027-01-01")
    expect(ongoing.map(({ name, left, isListed }) => [name, left, isListed])).toEqual([
      ["幽靈衝擊波", "剩 11 天", false],
      ["動量通行證第1波", "剩 11 天", false],
      ["狂信者的資格（貝蘿娜）", "剩 25 天", false],
      ["商人團物資II", "剩 25 天", false],
      ["終末任務", "剩 53 天", false],
      ["挑戰者S4", "剩 95 天", false],
    ])
    expect(soonestEnd).toBe("2027-01-12")
  })

  it("1/02 派對樂園明天結束，排最前面", () => {
    expect(ongoingRows("2027-01-02")).toEqual([
      ["明天結束", "warning", "派對樂園", "到 1/03（日）20:30", true],
      ["剩 10 天", "dim", "幽靈衝擊波", "到 1/12（二）", false],
      ["剩 10 天", "dim", "動量通行證第1波", "到 1/12（二）", false],
      ["剩 24 天", "dim", "狂信者的資格（貝蘿娜）", "到 1/26（二）", false],
      ["剩 24 天", "dim", "商人團物資II", "到 1/26（二）", false],
      ["剩 52 天", "dim", "終末任務", "到 2/23（二）", false],
      ["剩 94 天", "dim", "挑戰者S4", "到 4/06（二）", false],
    ])
  })

  it("1/03 最後一天只寫到幾點，其餘天數各少 1", () => {
    const rows = ongoingRows("2027-01-03")
    expect(rows[0]).toEqual(["今天結束", "warning", "派對樂園", "到 20:30", true])
    expect(rows.slice(1).map(([left]) => left)).toEqual(["剩 9 天", "剩 9 天", "剩 23 天", "剩 23 天", "剩 51 天", "剩 93 天"])
  })

  it.each([
    ["2027-01-04", "剩 8 天", "dim", false],
    ["2027-01-05", "剩 7 天", "strong", true],
  ])("%s 的幽靈衝擊波是「%s」", (day, left, tone, isListed) => {
    expect(ongoingRows(day).find(([, , name]) => name === "幽靈衝擊波")).toEqual([left, tone, "幽靈衝擊波", "到 1/12（二）", isListed])
  })

  it("備註跟著進行中那一列", () => {
    expect(on("2026-12-31").ongoing.find(({ name }) => name === "終末任務")?.note).not.toBe("")
  })
})

describe("接下來兩週（預設清單，一月）", () => {
  it("12/31", () => {
    const { within } = on("2026-12-31")
    expect(upcomingRows(within)).toEqual([["明天", "派對樂園｜18:00 開始，到 1/03（日）20:30"], ["1/03（日）", "星期天楓之谷"], ...AFTER_PARTY])
    expect(within[1]?.activities[0]?.note).toContain("燃燒地圖")
    expect(within[3]?.activities[1]?.note).toContain("轉移前")
  })

  it("1/01 有開始時間的活動今天開始，整天留在「今天」", () => {
    expect(upcomingRows(on("2027-01-01").within)).toEqual([
      ["今天", "派對樂園｜18:00 開始，到 1/03（日）20:30"],
      ["1/03（日）", "星期天楓之谷"],
      ...AFTER_PARTY,
    ])
  })

  it("1/02 下一次派對樂園進到兩週內", () => {
    expect(upcomingRows(on("2027-01-02").within)).toEqual([
      ["明天", "星期天楓之谷"],
      ...AFTER_PARTY,
      ["1/15（五）", "派對樂園｜18:00 開始，到 1/17（日）20:30"],
    ])
  })

  it("1/03 單日活動就是今天，整天留在「今天」", () => {
    expect(upcomingRows(on("2027-01-03").within)).toEqual([
      ["今天", "星期天楓之谷"],
      ...AFTER_PARTY,
      ["1/15（五）", "派對樂園｜18:00 開始，到 1/17（日）20:30"],
    ])
  })
})

describe("分到哪一塊", () => {
  function check(time: string, date: string, lastDay: string, until = "") {
    return CheckResult.createFrom({ ok: true, events: [{ name: "活動", time, dates: [{ date, note: "", lastDay, until }] }] })
  }
  const today = "2027-01-05"

  it.each([
    ["今天以前開始、今天結束", check("00:00", "2027-01-01", today), ["今天結束", ""], []],
    ["今天以前開始、明天結束，有結束時間", check("18:00", "2027-01-04", "2027-01-06", "20:30"), ["明天結束", "到 1/06（三）20:30"], []],
    ["剩 3 天", check("00:00", "2027-01-01", "2027-01-08"), ["剩 3 天", "到 1/08（五）"], []],
    ["剩 4 天", check("00:00", "2027-01-01", "2027-01-09"), ["剩 4 天", "到 1/09（六）"], []],
    ["整天的活動今天開始，剩 2 天也標今天開始", check("00:00", today, "2027-01-07"), ["今天開始", "到 1/07（四）"], []],
    ["有開始時間的活動今天開始", check("18:00", today, "2027-01-07", "20:30"), [], ["今天", "活動｜18:00 開始，到 1/07（四）20:30"]],
    ["單日活動就是今天", check("00:00", today, today), [], ["今天", "活動"]],
    ["當天結束的整天活動有結束時間", check("00:00", "2027-01-09", "2027-01-09", "20:30"), [], ["1/09（六）", "活動｜開始，到 20:30"]],
    ["兩週的最後一天", check("00:00", "2027-01-18", "2027-01-20"), [], ["1/18（一）", "活動｜開始，到 1/20（三）"]],
    ["昨天結束的不列", check("00:00", "2027-01-01", "2027-01-04"), [], []],
  ])("%s", (_, source, ongoing, upcoming) => {
    const got = activities(source, today)
    expect(got.ongoing.flatMap(({ left, period }) => [left, period])).toEqual(ongoing)
    expect(upcomingRows(got.within).flat()).toEqual(upcoming)
    expect(got.beyond).toEqual([])
  })

  it("兩週之後的另外放", () => {
    const got = activities(check("00:00", "2027-01-19", "2027-01-19"), today)
    expect(got.within).toEqual([])
    expect(upcomingRows(got.beyond)).toEqual([["1/19（二）", "活動"]])
  })

  it("同一天整天的在前，再照開始時間，再照清單順序", () => {
    const dates = [{ date: "2027-01-08", note: "", lastDay: "2027-01-09", until: "" }]
    const source = CheckResult.createFrom({
      ok: true,
      events: [
        { name: "晚上", time: "20:00", dates },
        { name: "下午", time: "14:00", dates },
        { name: "整天甲", time: "00:00", dates },
        { name: "整天乙", time: "00:00", dates },
      ],
    })
    expect(activities(source, today).within[0]?.activities.map(({ name }) => name)).toEqual(["整天甲", "整天乙", "下午", "晚上"])
  })
})

describe("腳本多給兩週之後的下一次派對樂園", () => {
  it.each<[string, string]>([
    ["2026-12-31", "1/15（五）"],
    ["2027-01-02", "1/29（五）"],
  ])("%s：進行中和兩週內都不變，兩週之後多 %s", (day, label) => {
    const before = on(day)
    const after = activities(CheckResult.createFrom({ ok: true, ...januaryWithNextParty(`${day} 10:00` as NextPartyDay) }), day)

    expect(before.beyond).toEqual([])
    expect(upcomingRows(after.beyond)).toEqual([[label, `派對樂園｜18:00 開始，到 ${label === "1/15（五）" ? "1/17" : "1/31"}（日）20:30`]])
    expect(after.ongoing).toEqual(before.ongoing)
    expect(after.soonestEnd).toBe(before.soonestEnd)
    expect(after.within).toEqual(before.within)
  })
})
