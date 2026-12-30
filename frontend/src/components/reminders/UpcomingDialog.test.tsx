import { onlineManager, type QueryClient } from "@tanstack/react-query"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { CancellablePromise } from "@wailsio/runtime"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CheckResult, Overview, Service as RemindersService, State } from "@bindings/reminders"
import { UpcomingDialog } from "@/components/reminders/UpcomingDialog"
import { useReminderDialogs } from "@/components/reminders/useReminderDialogs"
import { renderWithProviders } from "@/test/render"
import january from "@/test/reminderJanuaryDays.json" with { type: "json" }

const NEAR = { name: "近的活動", time: "00:00", dates: [{ date: "2027-01-12", note: "第十四天", lastDay: "2027-01-12", until: "" }] }
const FAR = { name: "遠的活動", time: "00:00", dates: [{ date: "2027-01-13", note: "第十五天", lastDay: "2027-01-13", until: "" }] }
const TASKS_TODAY = { date: "2026-12-30", time: "00:00", kind: "tasks", names: ["每日任務"] }

function Opener() {
  const { openUpcoming } = useReminderDialogs()
  return <button onClick={openUpcoming}>打開</button>
}

let queryClient: QueryClient

async function openWith(source: object, ticks: Partial<State> = {}) {
  const check = CheckResult.createFrom({ ok: true, ...source })
  vi.mocked(RemindersService.State).mockResolvedValue(new State({ hasFile: true, ...ticks }))
  vi.mocked(RemindersService.Overview).mockResolvedValue(new Overview({ check }))
  const { user, ...view } = renderWithProviders(
    <>
      <Opener />
      <UpcomingDialog />
    </>,
  )
  queryClient = view.queryClient
  await user.click(screen.getByText("打開"))
  return user
}

function openOn(at: keyof typeof january) {
  vi.setSystemTime(new Date(`${at.replace(" ", "T")}:00`))
  return openWith(january[at])
}

function section(name: string | RegExp) {
  return within(screen.getByRole("region", { name }))
}

function shownDays(toggle: HTMLElement) {
  const list = document.getElementById(toggle.getAttribute("aria-controls") ?? "")
  return [...list!.querySelectorAll("dt")].map((label) => label.textContent)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 30, 10) })
})

afterEach(() => {
  vi.useRealTimers()
})

describe("近期提醒", () => {
  it("讀不到之後按重試，讀取期間錯誤那一塊留著", async () => {
    const user = await openWith({})
    vi.mocked(RemindersService.Overview).mockRejectedValue(new Error("boom"))
    await queryClient.resetQueries()
    await screen.findByText(/讀不到提醒設定：/)

    vi.mocked(RemindersService.Overview).mockReturnValue(new Promise(() => undefined) as never)
    await user.click(screen.getByRole("button", { name: "重試" }))

    expect(await screen.findByRole("button", { name: "重試中…" })).toBeDisabled()
    expect(screen.queryByText("讀取提醒設定中…")).toBeNull()
  })

  it("由上到下是今天的待辦、進行中的活動、接下來兩週、之後的待辦", async () => {
    await openOn("2026-12-31 10:00")

    expect(await screen.findByRole("dialog", { name: "近期提醒" })).toBeVisible()
    expect((await screen.findAllByRole("region")).map((region) => within(region).getByRole("heading", { level: 2 }).textContent)).toEqual([
      "今天的待辦 0/7",
      "進行中的活動",
      "接下來兩週",
      "之後的待辦",
    ])
    expect(section(/^今天的待辦/).getAllByRole("checkbox")).toHaveLength(7)
    expect(section("之後的待辦").getByText("7 天內，每天重複的只列第一次")).toBeVisible()
    expect(section("之後的待辦").getByRole("heading", { name: "明天" })).toBeVisible()
  })

  it("進行中先只列 7 天內的，看全部把其餘接在後面，原本的列不動，重新打開回到沒展開", async () => {
    const user = await openOn("2026-12-31 10:00")
    const toggle = await screen.findByRole("button", { name: "看全部 6 個" })
    expect(shownDays(toggle)).toEqual(["今天開始"])
    expect(toggle).toHaveAttribute("aria-expanded", "false")

    await user.click(toggle)
    expect(toggle).toHaveTextContent("只看 7 天內")
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(shownDays(toggle)).toEqual(["今天開始", "剩 12 天", "剩 12 天", "剩 26 天", "剩 54 天", "剩 96 天"])
    expect(section("進行中的活動").getAllByRole("definition")[4]).toHaveTextContent(/^終末任務到 2\/23（二）；聯盟/)

    await user.click(toggle)
    expect(shownDays(toggle)).toEqual(["今天開始"])

    await user.click(toggle)
    screen.getByRole<HTMLDialogElement>("dialog").close()
    await user.click(screen.getByText("打開"))
    expect(await screen.findByRole("button", { name: "看全部 6 個" })).toHaveAttribute("aria-expanded", "false")
  })

  it("左欄的標籤照剩幾天換樣式", async () => {
    const period = (name: string, date: string, lastDay: string) => ({ name, time: "00:00", dates: [{ date, note: "", lastDay, until: "" }] })
    const user = await openWith({
      events: [
        period("今天開始的", "2026-12-30", "2027-01-20"),
        period("明天結束的", "2026-12-01", "2026-12-31"),
        period("剩五天的", "2026-12-01", "2027-01-04"),
        period("剩很久的", "2026-12-01", "2027-03-01"),
      ],
    })
    await user.click(await screen.findByRole("button", { name: "看全部 4 個" }))

    expect(screen.getByText("今天開始")).toHaveClass("text-info")
    expect(screen.getByText("明天結束")).toHaveClass("text-warning")
    expect(screen.getByText("剩 5 天")).not.toHaveClass("text-warning", "text-dim")
    expect(screen.getByText("剩 61 天")).toHaveClass("text-dim")
  })

  it("7 天內沒有要結束的時，寫幾個進行中和最快哪天結束", async () => {
    const user = await openOn("2027-01-01 10:00")
    const toggle = await screen.findByRole("button", { name: "看全部 6 個" })

    expect(section("進行中的活動").getByText(/6 個活動進行中，最快/)).toHaveTextContent("6 個活動進行中，最快 1/12（二）結束")
    await user.click(toggle)
    expect(shownDays(toggle)).toHaveLength(6)
    expect(section("接下來兩週").getAllByRole("term")[0]).toHaveTextContent("今天")
  })

  it("沒有進行中的活動時標題留著，沒有按鈕", async () => {
    await openWith({ events: [NEAR] })

    expect(await screen.findByText("近的活動")).toBeVisible()
    expect(section("進行中的活動").getByText("現在沒有進行中的活動")).toBeVisible()
    expect(screen.queryByRole("button", { name: /看全部/ })).not.toBeInTheDocument()
  })

  it("兩週內沒有、更遠才有時先寫兩週內沒有，看全部把兩週之後的接在下面", async () => {
    const user = await openWith({ events: [FAR] })
    const toggle = await screen.findByRole("button", { name: "看全部" })
    expect(screen.getByText("兩週內沒有要開始的活動")).toBeVisible()
    expect(shownDays(toggle)).toEqual([])

    await user.click(toggle)
    expect(toggle).toHaveTextContent("只看兩週")
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(section("接下來的活動").getByRole("heading", { name: "兩週之後" })).toBeVisible()
    expect(section("接下來的活動").getByRole("definition")).toHaveTextContent("遠的活動第十五天")
    expect(shownDays(toggle)).toEqual(["1/13（三）"])

    await user.click(toggle)
    expect(screen.getByRole("heading", { name: "接下來兩週" })).toBeVisible()
    expect(shownDays(toggle)).toEqual([])
  })

  it("同一天的活動共用一個日期", async () => {
    await openOn("2026-12-31 10:00")

    const coming = section("接下來兩週")
    expect((await coming.findAllByRole("term")).map((term) => term.textContent)).toEqual(["明天", "1/03（日）", "1/10（日）", "1/13（三）"])
    const starts = ["派對樂園18:00 開始，到", "星期天楓之谷燃燒地圖", "星期天楓之谷通過怪物公園", "動量通行證第2波開始，到", "角色轉移第1次開始，到"]
    expect(coming.getAllByRole("definition").map((row, index) => row.textContent?.startsWith(starts[index] ?? "？"))).toEqual(starts.map(() => true))
  })

  it("沒有活動時只剩今天的待辦", async () => {
    await openWith({ preview: [TASKS_TODAY] })

    expect(await screen.findByText("每日任務")).toBeVisible()
    expect(screen.getAllByRole("region")).toEqual([screen.getByRole("region", { name: /^今天的待辦/ })])
  })

  it("超過 3 項待辦才分兩欄", async () => {
    await openWith({
      preview: [
        { ...TASKS_TODAY, names: ["一", "二", "三"] },
        { ...TASKS_TODAY, date: "2026-12-31", names: ["四", "五", "六", "七"] },
      ],
    })
    await screen.findByText("一")

    expect(section(/^今天的待辦/).getByRole("list")).not.toHaveClass("columns-2")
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

describe("今天的待辦打勾", () => {
  const TODAY = "2026-12-30"
  const THREE = { preview: [{ ...TASKS_TODAY, names: ["一", "二", "三"] }] }

  function box(name: string) {
    return screen.getByRole<HTMLInputElement>("checkbox", { name })
  }

  function savesInto(saved: string[]) {
    vi.mocked(RemindersService.State).mockImplementation(() => CancellablePromise.resolve(new State({ hasFile: true, doneOn: TODAY, done: [...saved] })))
    vi.mocked(RemindersService.SetTaskDone).mockImplementation((_day, name, done) => {
      saved.splice(0, saved.length, ...saved.filter((other) => other !== name), ...(done ? [name] : []))
      return CancellablePromise.resolve()
    })
  }

  function heldSaves() {
    const releases: { save: () => void; fail: (error: Error) => void }[] = []
    const saved: string[] = []
    savesInto(saved)
    const write = vi.mocked(RemindersService.SetTaskDone).getMockImplementation()
    vi.mocked(RemindersService.SetTaskDone).mockImplementation((day, name, done) => {
      const { promise, resolve, reject } = CancellablePromise.withResolvers<void>()
      releases.push({ save: () => resolve(write?.(day, name, done)), fail: reject })
      return promise
    })
    return { releases, saved }
  }

  afterEach(() => {
    onlineManager.setOnline(true)
  })

  it("標題寫勾了幾個，勾了的還在原位", async () => {
    await openWith(THREE, { doneOn: TODAY, done: ["二"] })

    expect(await screen.findByRole("heading", { name: "今天的待辦 1/3" })).toBeVisible()
    expect(screen.getAllByRole("checkbox").map((input) => [input.closest("label")?.textContent, (input as HTMLInputElement).checked])).toEqual([
      ["一", false],
      ["二", true],
      ["三", false],
    ])
  })

  it("昨天勾的不算", async () => {
    await openWith(THREE, { doneOn: "2026-12-29", done: ["一", "二", "三"] })

    expect(await screen.findByRole("heading", { name: "今天的待辦 0/3" })).toBeVisible()
  })

  it("之後的待辦不能勾", async () => {
    await openWith({ preview: [TASKS_TODAY, { ...TASKS_TODAY, date: "2026-12-31", names: ["明天的事"] }] })

    expect(await screen.findAllByRole("checkbox")).toHaveLength(1)
    expect(section("之後的待辦").getByText("明天的事")).toBeVisible()
  })

  it("點了馬上變，不等存檔，並把畫面上的日期傳給後端", async () => {
    await openWith(THREE)
    const { releases } = heldSaves()

    fireEvent.click(await screen.findByRole("checkbox", { name: "二" }))

    expect(box("二")).toBeChecked()
    expect(screen.getByRole("heading", { name: "今天的待辦 1/3" })).toBeVisible()
    await waitFor(() => expect(RemindersService.SetTaskDone).toHaveBeenCalledExactlyOnceWith(TODAY, "二", true))
    releases[0]?.save()
  })

  it("點整列的文字也能勾，再點一次取消", async () => {
    const user = await openWith(THREE)
    savesInto([])

    await user.click(await screen.findByText("三"))
    expect(box("三")).toBeChecked()
    await user.click(screen.getByText("三"))
    expect(box("三")).not.toBeChecked()
    await waitFor(() =>
      expect(vi.mocked(RemindersService.SetTaskDone).mock.calls).toEqual([
        [TODAY, "三", true],
        [TODAY, "三", false],
      ]),
    )
  })

  it("連續點好幾個時照順序一個一個存，最後一個存完才重讀，中間不閃回去", async () => {
    const user = await openWith(THREE)
    const { releases, saved } = heldSaves()
    await screen.findByRole("checkbox", { name: "一" })
    const readsBefore = vi.mocked(RemindersService.State).mock.calls.length

    await user.click(box("一"))
    await user.click(box("二"))
    await user.click(box("一"))
    expect(RemindersService.SetTaskDone).toHaveBeenCalledTimes(1)

    releases[0]?.save()
    await waitFor(() => expect(RemindersService.SetTaskDone).toHaveBeenCalledTimes(2))
    expect([box("一").checked, box("二").checked]).toEqual([false, true])
    expect(RemindersService.State).toHaveBeenCalledTimes(readsBefore)

    releases[1]?.save()
    await waitFor(() => expect(RemindersService.SetTaskDone).toHaveBeenCalledTimes(3))
    releases[2]?.save()
    await waitFor(() => expect(RemindersService.State).toHaveBeenCalledTimes(readsBefore + 1))
    expect(saved).toEqual(["二"])
    expect([box("一").checked, box("二").checked, box("三").checked]).toEqual([false, true, false])
    expect(screen.getByRole("heading", { name: "今天的待辦 1/3" })).toBeVisible()
  })

  it("存失敗時那一項還原並寫原因，當時已經點的其他項目存成功也不會清掉，之後再點的存成功才消失", async () => {
    const user = await openWith(THREE)
    const { releases } = heldSaves()
    await user.click(await screen.findByRole("checkbox", { name: "一" }))
    await user.click(box("二"))

    releases[0]?.fail(new Error("settings: write failed"))
    expect(await screen.findByRole("alert")).toBeVisible()
    expect(section(/^今天的待辦/).getByRole("alert")).not.toBeEmptyDOMElement()
    expect([box("一").checked, box("二").checked]).toEqual([false, true])

    await waitFor(() => expect(RemindersService.SetTaskDone).toHaveBeenCalledTimes(2))
    releases[1]?.save()
    await waitFor(() => expect(screen.getByRole("heading", { name: "今天的待辦 1/3" })).toBeVisible())
    expect(screen.getByRole("alert")).toBeVisible()
    expect([box("一").checked, box("二").checked]).toEqual([false, true])

    await user.click(box("三"))
    await waitFor(() => expect(RemindersService.SetTaskDone).toHaveBeenCalledTimes(3))
    releases[2]?.save()
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
    expect([box("一").checked, box("二").checked, box("三").checked]).toEqual([false, true, true])
  })

  it("存到一半重讀設定，已經存好的勾不會閃掉", async () => {
    const user = await openWith(THREE)
    const { releases } = heldSaves()
    await user.click(await screen.findByRole("checkbox", { name: "一" }))
    await user.click(box("二"))
    await waitFor(() => expect(RemindersService.SetTaskDone).toHaveBeenCalledTimes(1))

    await queryClient.invalidateQueries({ queryKey: ["reminders", "state"] })
    releases[0]?.save()
    await waitFor(() => expect(RemindersService.SetTaskDone).toHaveBeenCalledTimes(2))

    expect([box("一").checked, box("二").checked]).toEqual([true, true])
    releases[1]?.save()
    await waitFor(() => expect(screen.getByRole("heading", { name: "今天的待辦 2/3" })).toBeVisible())
  })

  it("失敗後重讀設定還沒回來時點的那一次存成功，原因就消失", async () => {
    const user = await openWith(THREE)
    const { releases } = heldSaves()
    await user.click(await screen.findByRole("checkbox", { name: "一" }))
    await waitFor(() => expect(RemindersService.SetTaskDone).toHaveBeenCalledTimes(1))
    vi.mocked(RemindersService.State).mockReturnValueOnce(CancellablePromise.withResolvers<State>().promise)

    releases[0]?.fail(new Error("settings: not saved: disk full"))
    expect(await screen.findByRole("alert")).toHaveTextContent("設定沒有存成功，請再試一次")
    expect(box("一")).not.toBeChecked()

    await user.click(box("二"))
    await waitFor(() => expect(RemindersService.SetTaskDone).toHaveBeenCalledTimes(2))
    releases[1]?.save()
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
    expect(box("二")).toBeChecked()
  })

  it("沒有網路時也存得進去", async () => {
    onlineManager.setOnline(false)
    const user = await openWith(THREE)
    savesInto([])

    await user.click(await screen.findByRole("checkbox", { name: "一" }))

    await waitFor(() => expect(RemindersService.SetTaskDone).toHaveBeenCalledExactlyOnceWith(TODAY, "一", true))
    expect(box("一")).toBeChecked()
  })
})
