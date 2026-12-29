import { screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CheckResult, Overview, Service as RemindersService, State } from "@bindings/reminders"
import { UpcomingDialog } from "@/components/reminders/UpcomingDialog"
import { useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { renderWithProviders } from "@/test/render"
import reminderDays from "@/test/reminderDays.json" with { type: "json" }

const NEAR = { name: "近的活動", time: "00:00", dates: [{ date: "2027-01-12", note: "第十四天" }] }
const FAR = { name: "遠的活動", time: "00:00", dates: [{ date: "2027-01-13", note: "第十五天" }] }
const TASKS_TODAY = { date: "2026-12-30", time: "00:00", kind: "tasks", names: ["每日任務"] }

function Opener() {
  const { openUpcoming } = useReminderDialogs()
  return <button onClick={openUpcoming}>打開</button>
}

async function openWith(source: object) {
  const check = CheckResult.createFrom({ ok: true, ...source })
  vi.mocked(RemindersService.State).mockResolvedValue(new State({ hasFile: true }))
  vi.mocked(RemindersService.Overview).mockResolvedValue(new Overview({ check }))
  const { user } = renderWithProviders(
    <>
      <Opener />
      <UpcomingDialog />
    </>,
  )
  await user.click(screen.getByText("打開"))
  return user
}

function section(name: string) {
  return within(screen.getByRole("region", { name }))
}

function beyondList(toggle: HTMLElement) {
  return document.getElementById(toggle.getAttribute("aria-controls") ?? "")
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 30, 10) })
})

afterEach(() => {
  vi.useRealTimers()
})

describe("近期提醒", () => {
  it("由上到下是今天的待辦、兩週內的活動、之後的待辦", async () => {
    await openWith(reminderDays["2026-12-30 10:00"])

    expect(await screen.findByRole("dialog", { name: "近期提醒" })).toBeVisible()
    expect((await screen.findAllByRole("region")).map((region) => within(region).getByRole("heading", { level: 2 }).textContent)).toEqual([
      "今天的待辦",
      "兩週內的活動",
      "之後的待辦",
    ])
    expect(section("今天的待辦").getByText("12/30（三）")).toBeVisible()
    expect(section("今天的待辦").getAllByRole("listitem")).toHaveLength(11)
    expect(section("兩週內的活動").getByText("貝蘿娜搶先擊破、幽靈衝擊波")).toBeVisible()
    expect(section("之後的待辦").getByText("7 天內，每天重複的只列第一次")).toBeVisible()
    expect(section("之後的待辦").getByRole("heading", { name: "明天" })).toBeVisible()
  })

  it("看全部和只看兩週可以來回切，重新打開回到兩週", async () => {
    const user = await openWith(reminderDays["2026-12-30 10:00"])
    const toggle = await screen.findByRole("button", { name: "看全部" })
    const list = beyondList(toggle)
    expect([...list!.querySelectorAll("dt")].map((label) => label.textContent)).toEqual(["1/13（三）", "1/15（五）", "1/26（二）", "2/23（二）", "4/06（二）"])
    expect(list).toHaveClass("collapsible")
    expect(list).toHaveAttribute("inert")
    expect(toggle).toHaveAttribute("aria-expanded", "false")

    await user.click(toggle)
    expect(screen.getByRole("heading", { name: "全部活動" })).toBeVisible()
    expect(toggle).toHaveTextContent("只看兩週")
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(list).not.toHaveAttribute("inert")

    await user.click(toggle)
    expect(screen.getByRole("heading", { name: "兩週內的活動" })).toBeVisible()
    expect(toggle).toHaveTextContent("看全部")
    expect(list).toHaveAttribute("inert")

    await user.click(toggle)
    screen.getByRole<HTMLDialogElement>("dialog").close()
    await user.click(screen.getByText("打開"))

    const reopened = await screen.findByRole("button", { name: "看全部" })
    expect(reopened).toHaveAttribute("aria-expanded", "false")
    expect(beyondList(reopened)).toHaveAttribute("inert")
  })

  it("兩週後沒有活動時沒有看全部", async () => {
    await openWith({ events: [NEAR] })

    expect(await screen.findByText("近的活動")).toBeVisible()
    expect(screen.queryByRole("button", { name: "看全部" })).not.toBeInTheDocument()
  })

  it("兩週內沒有、更遠才有時先寫兩週內沒有活動，按看全部換成清單", async () => {
    const user = await openWith({ events: [FAR] })
    const toggle = await screen.findByRole("button", { name: "看全部" })
    expect(screen.getByText("兩週內沒有活動")).toBeVisible()
    expect(beyondList(toggle)).toHaveAttribute("inert")

    await user.click(toggle)
    expect(screen.queryByText("兩週內沒有活動")).not.toBeInTheDocument()
    expect(beyondList(toggle)).toHaveTextContent("1/13（三）遠的活動第十五天")
    expect(beyondList(toggle)).not.toHaveAttribute("inert")

    await user.click(toggle)
    expect(screen.getByText("兩週內沒有活動")).toBeVisible()
  })

  it("沒有活動也沒有通知時只剩今天的待辦", async () => {
    await openWith({ preview: [TASKS_TODAY] })

    expect(await screen.findByText("每日任務")).toBeVisible()
    expect(screen.getAllByRole("region")).toEqual([screen.getByRole("region", { name: "今天的待辦" })])
  })

  it("只有通知時也列在活動裡，前面寫時間，今天寫沒有待辦", async () => {
    await openWith({ preview: [{ date: "2026-12-30", time: "18:00", kind: "notices", names: ["兔兔樂園開始"] }] })

    expect(await screen.findByText("今天沒有待辦")).toBeVisible()
    expect(section("兩週內的活動").getByText("今天")).toBeVisible()
    expect(section("兩週內的活動").getByRole("definition")).toHaveTextContent("18:00兔兔樂園開始")
  })

  it("超過 3 項待辦才分兩欄", async () => {
    await openWith({
      preview: [
        { ...TASKS_TODAY, names: ["一", "二", "三"] },
        { ...TASKS_TODAY, date: "2026-12-31", names: ["四", "五", "六", "七"] },
      ],
    })
    await screen.findByText("一")

    expect(section("今天的待辦").getByRole("list")).not.toHaveClass("columns-2")
    expect(section("之後的待辦").getByRole("list")).toHaveClass("columns-2")
  })

  it("什麼都沒有時說明怎麼新增", async () => {
    await openWith({})

    expect(await screen.findByText("近期沒有提醒")).toBeVisible()
    expect(
      screen.getByText("到 reminders 網頁新增待辦或活動並下載，再到設定的「自訂清單」選擇那個檔案。也可能是待辦的開始日或結束日不在這 7 天內。"),
    ).toBeVisible()
    expect(screen.queryByRole("region")).not.toBeInTheDocument()
  })
})
