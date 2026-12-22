import { screen, waitFor, within } from "@testing-library/react"
import { Dialogs } from "@wailsio/runtime"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { Account, LoginInfo, LoginService } from "@bindings/beanfun"
import {
  Channel,
  CheckResult,
  Counts,
  Event as ReminderEvent,
  EventDate,
  Overview,
  PreviewEntry,
  PreviewKind,
  Service as RemindersService,
  State,
  TestResult,
} from "@bindings/reminders"
import App from "@/App"
import { dayOf } from "@/lib/reminders"
import { renderWithProviders } from "@/test/render"
import { emitWailsEvent } from "@/test/wailsEvents"

const reminders = vi.mocked(RemindersService)
const DAY = 24 * 60 * 60_000

function day(offset: number) {
  return dayOf(Date.now() + offset * DAY)
}

function goodCheck(source: Partial<CheckResult> = {}) {
  return new CheckResult({
    ok: true,
    channel: Channel.ChannelDiscord,
    counts: new Counts({ items: 12, events: 2 }),
    preview: [
      new PreviewEntry({ date: day(0), time: "00:00", kind: PreviewKind.PreviewTasks, names: ["每日任務", "每週 Boss"] }),
      new PreviewEntry({ date: day(1), time: "20:00", kind: PreviewKind.PreviewNotices, names: ["週末加碼開始"] }),
    ],
    events: [
      new ReminderEvent({
        name: "Happy Day 加碼",
        time: "20:00",
        dates: [1, 8, 15, 22, 29].map((offset) => new EventDate({ date: day(offset), note: `第 ${offset} 天` })),
      }),
    ],
    ...source,
  })
}

let saved: State

function summary(_: string, element: Element | null) {
  return element?.tagName === "SPAN" && element.textContent === "12 個提醒・2 個活動・發到 Discord・12/14 選取"
}

function seed(state: Partial<State>, overview: Partial<Overview> = {}) {
  saved = new State({ fileName: "reminders.json", chosenOn: "2026-12-14", ...state })
  reminders.State.mockImplementation((async () => saved) as unknown as typeof RemindersService.State)
  reminders.Overview.mockResolvedValue(new Overview({ check: goodCheck(), ...overview }))
  reminders.SetEnabled.mockImplementation((async (on: boolean) => {
    saved = Object.assign(new State(), saved, { enabled: on })
  }) as unknown as typeof RemindersService.SetEnabled)
}

async function renderHome() {
  vi.mocked(LoginService.ListLogins).mockResolvedValue([new LoginInfo({ id: "a", label: "帳號甲", name: "" })])
  vi.mocked(LoginService.GetAccounts).mockResolvedValue([new Account({ sid: "sid-a", ssn: "ssn-a", sname: "楓之谷甲" })])
  const view = renderWithProviders(<App />)
  await screen.findByText("sid-a")
  return view
}

async function openManage(view: Awaited<ReturnType<typeof renderHome>>, opener: string | RegExp) {
  await view.user.click(await screen.findByRole("button", { name: opener }))
  const upcoming = screen.queryByRole("dialog", { name: "接下來 7 天" })
  if (upcoming) await view.user.click(within(upcoming).getByRole("button", { name: "設定" }))
  return within(await screen.findByRole("dialog", { name: "提醒設定" }))
}

function homeButton(name: string | RegExp) {
  return within(document.querySelector<HTMLElement>(".page-stack")!).findByRole("button", { name })
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined)
})

describe("首頁提醒卡片", () => {
  it("還沒選檔時不執行腳本，按設定直接到提醒設定", async () => {
    seed({ hasFile: false })
    const view = await renderHome()

    expect(await screen.findByText("每天整理待辦，活動到點提醒你")).toBeVisible()
    expect(reminders.Overview).not.toHaveBeenCalled()
    await view.user.click(within(screen.getByText("每天整理待辦，活動到點提醒你").closest<HTMLElement>(".panel")!).getByRole("button", { name: "設定" }))
    expect(screen.getByRole("dialog", { name: "提醒設定" })).toBeVisible()
  })

  it("按不需要會記住並收起卡片，之後可以從設定頁打開", async () => {
    seed({ hasFile: false })
    reminders.SetCardHidden.mockImplementation((async () => {
      saved = Object.assign(new State(), saved, { cardHidden: true })
    }) as unknown as typeof RemindersService.SetCardHidden)
    const { user } = await renderHome()

    await user.click(await screen.findByRole("button", { name: "不需要" }))

    await waitFor(() => expect(screen.queryByText("每天整理待辦，活動到點提醒你")).toBeNull())
    expect(reminders.SetCardHidden).toHaveBeenCalledWith(true)
    await user.click(screen.getByRole("button", { name: "設定" }))
    await user.click(await screen.findByRole("button", { name: "設定遊戲重置提醒" }))
    expect(screen.getByRole("dialog", { name: "提醒設定" })).toBeVisible()
  })

  it("開著時寫今天的待辦", async () => {
    seed({ hasFile: true, enabled: true })
    await renderHome()

    expect(await homeButton(/今天 2 個待辦/)).toHaveTextContent("每日任務・每週 Boss")
  })

  it("關著時可以直接開啟", async () => {
    seed({ hasFile: true, enabled: false })
    const { user } = await renderHome()

    expect(await homeButton(/提醒已關閉/)).toHaveTextContent("接下來 7 天的待辦投票、通知和活動都不會發送")
    await user.click(await homeButton("開啟"))

    expect(reminders.SetEnabled).toHaveBeenCalledWith(true)
    expect(await homeButton(/今天 2 個待辦/)).toBeVisible()
  })

  it.each([
    ["排程已經在發", { blockedByTasks: true }, "電腦上已經有別的地方裝的提醒排程"],
    ["設定檔不合格", { check: new CheckResult({ errors: ["壞了"] }) }, "設定檔有問題，提醒不會發送"],
  ])("%s時優先提示", async (_name, overview, text) => {
    seed({ hasFile: true, enabled: true }, overview)
    await renderHome()

    expect(await screen.findByText(new RegExp(text))).toBeVisible()
    expect(screen.queryByText(/今天 2 個待辦/)).toBeNull()
  })

  it.each([
    ["reminders: install.ps1: deelevate: no desktop user to write as", "這次開啟時找不到 Windows 桌面"],
    ["reminders: script gave no usable result", "讀不到提醒設定，點開可以重試"],
  ])("讀取失敗「%s」", async (message, text) => {
    seed({ hasFile: true, enabled: true })
    reminders.Overview.mockRejectedValue(new Error(message))
    await renderHome()

    expect(await screen.findByText(new RegExp(text))).toBeVisible()
  })

  it("後端說提醒有變時重新讀取", async () => {
    seed({ hasFile: true, enabled: true })
    await renderHome()
    await homeButton(/今天 2 個待辦/)

    reminders.Overview.mockResolvedValue(new Overview({ check: goodCheck({ preview: [], events: [] }) }))
    await emitWailsEvent("reminders:changed")

    expect(await homeButton(/接下來 7 天沒有會發的提醒/)).toBeVisible()
  })
})

describe("接下來 7 天", () => {
  it("分活動和提醒，超過三個日期先收起來", async () => {
    seed({ hasFile: true, enabled: true })
    const { user } = await renderHome()
    await user.click(await homeButton(/今天 2 個待辦/))
    const dialog = within(screen.getByRole("dialog", { name: "接下來 7 天" }))

    expect(dialog.getByText("發到 Discord・跟著 launcher")).toBeVisible()
    expect(dialog.getByRole("heading", { name: "Happy Day 加碼" })).toBeVisible()
    expect(dialog.getByText("待辦")).toBeVisible()
    expect(dialog.getByText("週末加碼開始")).toBeVisible()
    expect(dialog.getByText("第 22 天").closest("[inert]")).not.toBeNull()

    await user.click(dialog.getByRole("button", { name: "再顯示 2 個日期" }))

    expect(dialog.getByText("第 22 天").closest("[inert]")).toBeNull()
    expect(dialog.getByRole("button", { name: "收起" })).toHaveAttribute("aria-expanded", "true")
  })

  it("關著時說明不會發送", async () => {
    seed({ hasFile: true, enabled: false })
    const { user } = await renderHome()
    await user.click(await homeButton(/提醒已關閉/))

    expect(screen.getByText("提醒已關閉，下面的時間都不會發送。")).toBeVisible()
  })

  it("設定和接下來 7 天互相打開時不會一直疊上去", async () => {
    seed({ hasFile: true, enabled: true })
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)

    await view.user.click(manage.getByRole("button", { name: "接下來 7 天" }))

    expect(screen.getByRole("dialog", { name: "接下來 7 天" })).toBeVisible()
    expect(screen.queryByRole("dialog", { name: "提醒設定" })).toBeNull()
  })
})

describe("提醒設定", () => {
  it("有檔案時寫檔名和摘要，有 webhook 就提醒不要傳給別人", async () => {
    seed({ hasFile: true, enabled: true })
    const manage = await openManage(await renderHome(), /今天 2 個待辦/)

    expect(manage.getByText("reminders.json")).toBeVisible()
    expect(manage.getByText(summary)).toBeVisible()
    expect(manage.getByText("檔案裡有 webhook 網址，不要傳給別人。")).toBeVisible()
  })

  it("沒有 webhook 時不出現分享警告", async () => {
    seed({ hasFile: true, enabled: true }, { check: goodCheck({ channel: Channel.ChannelWindows }) })
    const manage = await openManage(await renderHome(), /今天 2 個待辦/)

    expect(manage.queryByText(/不要傳給別人/)).toBeNull()
  })

  it("第一次選檔成功後顯示檔案，但不會自己開啟", async () => {
    seed({ hasFile: false })
    vi.mocked(Dialogs.OpenFile).mockResolvedValue("C:\\r\\reminders.json")
    reminders.Choose.mockImplementation((async () => {
      saved = Object.assign(new State(), saved, { hasFile: true })
      return goodCheck()
    }) as unknown as typeof RemindersService.Choose)
    const view = await renderHome()
    await view.user.click(
      within((await screen.findByText("每天整理待辦，活動到點提醒你")).closest<HTMLElement>(".panel")!).getByRole("button", { name: "設定" }),
    )
    const manage = within(screen.getByRole("dialog", { name: "提醒設定" }))
    expect(manage.getByRole("switch")).toBeDisabled()

    await view.user.click(manage.getByRole("button", { name: "選擇設定檔…" }))

    expect(await manage.findByText(summary)).toBeVisible()
    expect(manage.getByRole("switch")).not.toBeChecked()
    expect(reminders.SetEnabled).not.toHaveBeenCalled()
    expect(manage.getByText("已套用新的設定檔")).toBeInTheDocument()
  })

  it("新檔不合格時照原文列出問題，說明仍用原本的設定", async () => {
    seed({ hasFile: true, enabled: true })
    vi.mocked(Dialogs.OpenFile).mockResolvedValue("C:\\r\\bad.json")
    reminders.Choose.mockResolvedValue(new CheckResult({ errors: ["第 3 項：time 格式必須是 HH:mm", "第 5 項：name 重複"] }))
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)

    await view.user.click(manage.getByRole("button", { name: "重新選擇…" }))

    const alert = await manage.findByRole("alert")
    expect(alert).toHaveTextContent("新選的檔案有 2 個問題，沒有套用")
    expect(
      within(alert)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["第 3 項：time 格式必須是 HH:mm", "第 5 項：name 重複"])
    expect(alert).toHaveTextContent("目前仍使用上面這份設定")
  })

  it("取消選檔不做任何事", async () => {
    seed({ hasFile: true, enabled: true })
    vi.mocked(Dialogs.OpenFile).mockRejectedValue(new Error("cancelled by user"))
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)

    await view.user.click(manage.getByRole("button", { name: "重新選擇…" }))

    await waitFor(() => expect(reminders.NoteDialogCancelled).toHaveBeenCalled())
    expect(reminders.Choose).not.toHaveBeenCalled()
    expect(manage.queryByRole("alert")).toBeNull()
  })

  it("還沒選檔時說先選檔，不叫人去開不能按的開關", async () => {
    seed({ hasFile: false, cardHidden: true })
    const view = await renderHome()
    await view.user.click(screen.getByRole("button", { name: "設定" }))
    const manage = await openManage(view, "設定遊戲重置提醒")

    expect(manage.getByText("選擇設定檔後才能測試")).toBeVisible()
  })

  it("關著時不能測試 Discord，開啟後可以，結果寫在按鈕下面", async () => {
    seed({ hasFile: true, enabled: false })
    reminders.SendTest.mockResolvedValue(new TestResult({ ok: true, channel: Channel.ChannelDiscord }))
    const view = await renderHome()
    const manage = await openManage(view, /提醒已關閉/)
    expect(manage.getByRole("button", { name: "發送測試訊息" })).toBeDisabled()
    expect(manage.getByText("開啟「跟著 launcher」後才能測試")).toBeVisible()

    await view.user.click(manage.getByRole("switch", { name: "跟著 launcher" }))
    await waitFor(() => expect(manage.getByRole("button", { name: "發送測試訊息" })).toBeEnabled())
    await view.user.click(manage.getByRole("button", { name: "發送測試訊息" }))

    expect(await manage.findByText("已送出。到 Discord 頻道確認有沒有收到。")).toBeVisible()
  })

  it("關著時仍可以測試 Windows 通知，失敗寫原因", async () => {
    seed({ hasFile: true, enabled: false }, { check: goodCheck({ channel: Channel.ChannelWindows }) })
    reminders.SendTest.mockResolvedValue(new TestResult({ ok: false, channel: Channel.ChannelWindows, reason: "toast_failed" }))
    const view = await renderHome()
    const manage = await openManage(view, /提醒已關閉/)

    await view.user.click(manage.getByRole("button", { name: "跳一則測試通知" }))

    expect(await manage.findByText("沒有送出：Windows 通知跳不出來，檢查 Windows 的通知設定。")).toBeVisible()
  })

  it("腳本跑不起來時仍然可以關掉提醒", async () => {
    seed({ hasFile: true, enabled: true })
    reminders.Overview.mockRejectedValue(new Error("reminders: script gave no usable result"))
    const view = await renderHome()
    const manage = await openManage(view, /遊戲重置提醒/)

    await view.user.click(manage.getByRole("switch", { name: "跟著 launcher" }))

    expect(reminders.SetEnabled).toHaveBeenCalledWith(false)
    await waitFor(() => expect(manage.getByRole("switch")).not.toBeChecked())
  })

  it("開關沒存成功時回到原本的狀態並說明", async () => {
    seed({ hasFile: true, enabled: false })
    reminders.SetEnabled.mockRejectedValue(new Error("settings: not saved: disk full"))
    const view = await renderHome()
    const manage = await openManage(view, /提醒已關閉/)

    await view.user.click(manage.getByRole("switch"))

    expect(await manage.findByText("設定沒有存成功，請再試一次")).toBeVisible()
    expect(manage.getByRole("switch")).not.toBeChecked()
  })
})
