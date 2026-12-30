import { screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Channel, CheckResult, EventDate, ListKind, Overview, PreviewEntry, PreviewKind, Event as ReminderEvent, Service, State } from "@bindings/reminders"
import { ReminderCard } from "@/components/reminders/ReminderCard"
import { renderWithProviders } from "@/test/render"
import reminderJanuaryDays from "@/test/reminderJanuaryDays.json" with { type: "json" }

const TODAY = "2027-01-04"
const DETAIL = "看進行中和接下來的活動"
const task = new PreviewEntry({ date: TODAY, time: "00:00", kind: PreviewKind.PreviewTasks, names: ["週王", "賣結晶石"] })
const started = new ReminderEvent({ name: "兔兔樂園", time: "18:00", dates: [new EventDate({ date: "2027-01-03", lastDay: "2027-01-05", until: "20:30" })] })

async function cardText(at: string, check: Partial<CheckResult>, channel = Channel.ChannelWindows, ticks: Partial<State> = {}) {
  vi.setSystemTime(new Date(at.replace(" ", "T")))
  vi.mocked(Service.State).mockResolvedValue(new State({ hasFile: true, list: ListKind.ListDefault, channel, ...ticks }))
  vi.mocked(Service.Overview).mockResolvedValue(new Overview({ check: CheckResult.createFrom({ ...check, ok: true }) }))
  renderWithProviders(<ReminderCard />)
  const title = await screen.findByText(/^(今天|近期)/)
  return { title: title.textContent, rest: title.nextElementSibling?.textContent ?? "", detail: title.parentElement?.nextElementSibling?.textContent }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe("首頁卡片只寫今天的待辦", () => {
  it.each<[string, Partial<CheckResult>, string[], string, string]>([
    ["還有沒做的", { events: [started], preview: [task] }, ["週王"], "今天的待辦 1/2", "賣結晶石"],
    ["一個都沒勾", { events: [], preview: [task] }, [], "今天的待辦 0/2", "週王・賣結晶石"],
    ["都做完", { events: [started], preview: [task] }, ["賣結晶石", "週王"], "今天的待辦都完成了", ""],
    ["今天沒有待辦", { events: [started], preview: [] }, [], "今天沒有待辦", ""],
  ])("%s", async (_, check, done, title, rest) => {
    expect(await cardText(`${TODAY} 10:00`, check, Channel.ChannelWindows, { doneOn: TODAY, done })).toEqual({ title, rest, detail: DETAIL })
  })

  it("不寫活動", async () => {
    await cardText(`${TODAY} 10:00`, { events: [started], preview: [task] })

    expect(screen.getByRole("button")).not.toHaveTextContent(/兔兔樂園|個活動/)
  })

  it("清單完全沒東西時寫近期沒有提醒", async () => {
    expect(await cardText(`${TODAY} 10:00`, { events: [], preview: [] })).toEqual({ title: "近期沒有提醒", rest: "", detail: "點開看怎麼新增" })
  })

  it("昨天勾的不算", async () => {
    expect((await cardText(`${TODAY} 10:00`, { preview: [task] }, Channel.ChannelWindows, { doneOn: "2027-01-03", done: ["週王"] })).title).toBe(
      "今天的待辦 0/2",
    )
  })

  it("清單沒有的名稱不算進度", async () => {
    expect((await cardText(`${TODAY} 10:00`, { preview: [task] }, Channel.ChannelWindows, { doneOn: TODAY, done: ["已經拿掉的待辦"] })).title).toBe(
      "今天的待辦 0/2",
    )
  })

  it("1/02 的一月清單：進行中有 7 個活動，卡片只寫待辦", async () => {
    const at = "2027-01-02 10:00"
    const card = await cardText(at, CheckResult.createFrom(reminderJanuaryDays[at]))

    expect(card.title).toMatch(/^今天的待辦 0\/\d+$/)
    expect(card.detail).toBe(DETAIL)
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
