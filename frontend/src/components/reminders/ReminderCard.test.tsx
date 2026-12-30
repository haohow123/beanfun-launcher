import { screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Channel, CheckResult, EventDate, ListKind, Overview, PreviewEntry, PreviewKind, Event as ReminderEvent, Service, State } from "@bindings/reminders"
import { ReminderCard } from "@/components/reminders/ReminderCard"
import { renderWithProviders } from "@/test/render"
import reminderDays from "@/test/reminderDays.json" with { type: "json" }

const TODAY = "2027-01-04"
const task = new PreviewEntry({ date: TODAY, time: "00:00", kind: PreviewKind.PreviewTasks, names: ["週王"] })
const started = new ReminderEvent({ name: "兔兔樂園", time: "18:00", dates: [new EventDate({ date: "2027-01-03", lastDay: "2027-01-05", until: "20:30" })] })

function activity(name: string, date: string, note = "", time = "00:00") {
  return new ReminderEvent({ name, time, dates: [new EventDate({ date, note, lastDay: date })] })
}

async function cardText(at: string, check: Partial<CheckResult>, channel = Channel.ChannelWindows, ticks: Partial<State> = {}) {
  vi.setSystemTime(new Date(at.replace(" ", "T")))
  vi.mocked(Service.State).mockResolvedValue(new State({ hasFile: true, list: ListKind.ListDefault, channel, ...ticks }))
  vi.mocked(Service.Overview).mockResolvedValue(new Overview({ check: CheckResult.createFrom({ ...check, ok: true }) }))
  renderWithProviders(<ReminderCard />)
  const title = await screen.findByText(/^(今天|近期)/)
  return { title: title.textContent, lines: title.nextElementSibling?.textContent.split("\n") ?? [] }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe("首頁卡片的五天標準答案", () => {
  it.each<[keyof typeof reminderDays, string, unknown[]]>([
    ["2026-12-30 10:00", "今天 1 個活動、待辦 0/11", ["商人團物資支援II 維護後開始，到 1/26", expect.stringMatching(/^[^・]+(・[^・]+){10}$/)]],
    ["2027-01-02 10:00", "今天的待辦 0/2", [expect.stringMatching(/^[^・]+・[^・]+$/), "明天 星期天楓之谷"]],
    [
      "2027-01-03 10:00",
      "今天 1 個活動、待辦 0/3",
      [expect.stringMatching(/^星期天楓之谷 燃燒地圖最高第15階段/), expect.stringMatching(/^[^・]+(・[^・]+){2}$/)],
    ],
    ["2027-01-06 10:00", "今天的待辦 0/12", [expect.stringMatching(/^[^・]+(・[^・]+){11}$/), "明天 羊群牧場、貝蘿娜搶先擊破"]],
    [
      "2027-01-12 10:00",
      "今天 3 個活動、待辦 0/2",
      ["貝蘿娜搶先擊破 最後一天", "幽靈衝擊波 最後一天", "動量通行證 第1波最後一天", "每日/怪公/Happy Day簽到・幸運箱/票卷商店方塊重置"],
    ],
  ])("%s", async (at, title, lines) => {
    const card = await cardText(at, CheckResult.createFrom(reminderDays[at]))

    expect(card.title).toBe(title)
    expect(card.lines).toEqual(lines)
  })
})

describe("首頁卡片的標題", () => {
  it.each<[string, Partial<CheckResult>, string, string[]]>([
    ["有活動，也有待辦", { events: [activity("羊群牧場", TODAY, "開始")], preview: [task] }, "今天 1 個活動、待辦 0/1", ["羊群牧場 開始", "週王"]],
    ["只有活動", { events: [activity("羊群牧場", TODAY, "開始", "18:00")], preview: [] }, "今天 1 個活動", ["18:00 羊群牧場 開始"]],
    ["進行中的也算一個活動", { events: [started], preview: [] }, "今天 1 個活動", ["兔兔樂園 進行中，到 1/05（二）20:30"]],
    ["只有待辦", { events: [], preview: [task] }, "今天的待辦 0/1", ["週王"]],
    ["都沒有", { events: [activity("羊群牧場", "2027-01-07")], preview: [] }, "今天沒有活動和待辦", ["1/07（四） 羊群牧場"]],
    ["近期沒有提醒", { events: [], preview: [] }, "近期沒有提醒", ["點開看怎麼新增"]],
  ])("%s", async (_, check, title, lines) => {
    expect(await cardText(`${TODAY} 10:00`, check)).toEqual({ title, lines })
  })

  it("今天的活動最多三行，標題照樣算全部", async () => {
    const events = ["甲", "乙", "丙", "丁"].map((name) => activity(name, TODAY, `${name}的說明`))

    expect(await cardText(`${TODAY} 10:00`, { events, preview: [task] })).toEqual({
      title: "今天 4 個活動、待辦 0/1",
      lines: ["甲 甲的說明", "乙 乙的說明", "丙 丙的說明", "週王"],
    })
  })
})

describe("首頁卡片的進度", () => {
  const FIVE = ["每日/怪公/Happy Day簽到", "週王", "賣結晶石", "神祕氣息", "史詩副本"]

  async function ticked(at: keyof typeof reminderDays, done: string[], doneOn = at.slice(0, 10)) {
    return cardText(at, CheckResult.createFrom(reminderDays[at]), Channel.ChannelWindows, { doneOn, done })
  }

  it("12/30 勾 5 個：標題寫 5/11，待辦那行只列還沒勾的", async () => {
    const card = await ticked("2026-12-30 10:00", FIVE)

    expect(card.title).toBe("今天 1 個活動、待辦 5/11")
    expect(card.lines).toEqual([
      "商人團物資支援II 維護後開始，到 1/26",
      "公會水道/旗幟/任務・師徒商店・每週 3000 隻・活動硬幣商店方塊・紅月(2300-0030關閉, 要注意時間)・幽靈衝擊波：本週經驗值",
    ])
  })

  it("1/02 全部勾完：沒有待辦那行，下面寫下一個活動", async () => {
    expect(await ticked("2027-01-02 10:00", ["每日/怪公/Happy Day簽到", "羊群牧場：收集羊毛球"])).toEqual({
      title: "今天的待辦都完成了",
      lines: ["明天 星期天楓之谷"],
    })
  })

  it("1/12 勾 1 個", async () => {
    const card = await ticked("2027-01-12 10:00", ["每日/怪公/Happy Day簽到"])

    expect(card.title).toBe("今天 3 個活動、待辦 1/2")
    expect(card.lines.at(-1)).toBe("幸運箱/票卷商店方塊重置")
  })

  it("有活動，待辦都做完了", async () => {
    const card = await ticked("2027-01-12 10:00", ["每日/怪公/Happy Day簽到", "幸運箱/票卷商店方塊重置"])

    expect(card).toEqual({ title: "今天 3 個活動、待辦都完成了", lines: ["貝蘿娜搶先擊破 最後一天", "幽靈衝擊波 最後一天", "動量通行證 第1波最後一天"] })
  })

  it("昨天勾的不算", async () => {
    expect((await ticked("2027-01-12 10:00", ["每日/怪公/Happy Day簽到"], "2027-01-11")).title).toBe("今天 3 個活動、待辦 0/2")
  })

  it("清單沒有的名稱不算進度", async () => {
    expect((await ticked("2027-01-12 10:00", ["已經拿掉的待辦"])).title).toBe("今天 3 個活動、待辦 0/2")
  })
})

it("不發提醒時卡片照樣說明目前不會發", async () => {
  await cardText(`${TODAY} 10:00`, { events: [], preview: [task] }, Channel.ChannelOff)

  expect(screen.getByRole("button")).toHaveAccessibleName(/目前不會發提醒/)
})

it("第一次的卡片寫近期的活動和待辦", async () => {
  vi.mocked(Service.State).mockResolvedValue(new State({ hasFile: false }))
  renderWithProviders(<ReminderCard />)

  expect(await screen.findByText("近期的活動和待辦")).toBeVisible()
})
