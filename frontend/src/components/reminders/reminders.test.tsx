import { screen, waitFor, within } from "@testing-library/react"
import { Clipboard, Dialogs } from "@wailsio/runtime"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Account, LoginInfo, LoginService } from "@bindings/beanfun"
import {
  ApplyResult,
  Channel,
  CheckResult,
  Counts,
  Event as ReminderEvent,
  EventDate,
  Overview,
  PreviewEntry,
  PreviewKind,
  RemoveResult,
  Service as RemindersService,
  State,
  TaskOwner,
  Tasks,
  TestResult,
} from "@bindings/reminders"
import App from "@/App"
import { dayOf, remindersValue } from "@/lib/reminders"
import { REMOVE_TASKS_COMMAND } from "@/lib/reminderTasks"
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
    times: ["00:00", "20:00"],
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
  const chosen = state.hasFile ? { fileName: "reminders.json", chosenOn: "2026-12-14" } : {}
  saved = new State({ ...chosen, ...state })
  reminders.State.mockImplementation((async () => saved) as unknown as typeof RemindersService.State)
  reminders.Overview.mockResolvedValue(new Overview({ check: goodCheck(), tasks: new Tasks({ owner: TaskOwner.TasksNone }), ...overview }))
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

function remindersSection() {
  return within(document.getElementById("settings-reminders")!)
}

async function openManage(view: Awaited<ReturnType<typeof renderHome>>, opener: string | RegExp) {
  await view.user.click(await screen.findByRole("button", { name: opener }))
  const upcoming = screen.queryByRole("dialog", { name: "接下來 7 天" })
  if (upcoming) await view.user.click(within(upcoming).getByRole("button", { name: "設定" }))
  await screen.findByRole("heading", { name: "設定" })
  const section = remindersSection()
  if (opener === "設定") await view.user.click(section.getByRole("heading", { name: "遊戲重置提醒" }))
  return section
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
    expect(remindersSection().getByRole("heading", { name: "設定檔" })).toBeVisible()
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
    await user.click(await screen.findByRole("heading", { name: "遊戲重置提醒" }))
    expect(remindersSection().getByRole("heading", { name: "設定檔" })).toBeVisible()
  })

  it("別的地方裝的排程在發時，首頁照常顯示，不跳警告", async () => {
    seed({ hasFile: true, enabled: false }, { tasks: new Tasks({ owner: TaskOwner.TasksOther, count: 2 }) })
    await renderHome()

    expect(await homeButton(/今天 2 個待辦/)).toBeVisible()
    expect(screen.queryByText(/別的地方裝的提醒排程/)).toBeNull()
    expect(screen.queryByText(/發送提醒已關閉/)).toBeNull()
  })

  it("開著時寫今天的待辦", async () => {
    seed({ hasFile: true, enabled: true })
    await renderHome()

    expect(await homeButton(/今天 2 個待辦/)).toHaveTextContent("每日任務・每週 Boss")
  })

  it("關著時可以直接開啟", async () => {
    seed({ hasFile: true, enabled: false })
    const { user } = await renderHome()

    expect(await homeButton(/發送提醒已關閉/)).toHaveTextContent("接下來 7 天的待辦投票、通知和活動都不會發送")
    await user.click(await homeButton("開啟"))

    expect(reminders.SetEnabled).toHaveBeenCalledWith(true)
    expect(await homeButton(/今天 2 個待辦/)).toBeVisible()
  })

  it.each([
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

describe("排程在 launcher 外面變動", () => {
  function later(ms: number) {
    const now = Date.now() + ms
    vi.spyOn(Date, "now").mockImplementation(() => now)
  }

  afterEach(() => {
    vi.mocked(Date.now).mockRestore?.()
  })

  it("切回視窗時，首頁和設定頁都改成目前的狀態", async () => {
    const installed = new Tasks({ owner: TaskOwner.TasksLauncher, count: 1, times: ["21:54"] })
    seed({ hasFile: true, scheduled: true }, { tasks: installed })
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)
    expect(await manage.findByText(/已安裝 1 個排程/)).toBeVisible()

    reminders.Overview.mockResolvedValue(new Overview({ check: goodCheck(), tasks: new Tasks({ owner: TaskOwner.TasksNone }) }))
    later(11_000)
    await emitWailsEvent("common:WindowFocus")

    await waitFor(() => expect(manage.getByRole("radio", { name: "launcher 開著時" })).toBeChecked())
    expect(manage.queryByText(/已安裝 1 個排程/)).toBeNull()
    await view.user.click(screen.getByRole("button", { name: "返回" }))
    expect(await homeButton(/發送提醒已關閉/)).toBeVisible()
  })

  it("剛讀過就切回視窗，不重跑腳本", async () => {
    seed({ hasFile: true, enabled: true })
    await renderHome()
    await homeButton(/今天 2 個待辦/)
    const runs = reminders.Overview.mock.calls.length

    await emitWailsEvent("common:WindowFocus")

    expect(reminders.Overview).toHaveBeenCalledTimes(runs)
  })

  it("沒用提醒時，切回視窗不執行腳本", async () => {
    seed({ hasFile: false })
    await renderHome()
    await emitWailsEvent("common:WindowFocus")
    expect(reminders.Overview).not.toHaveBeenCalled()
  })
})

describe("接下來 7 天", () => {
  it("分活動和提醒，超過三個日期先收起來", async () => {
    seed({ hasFile: true, enabled: true })
    const { user } = await renderHome()
    await user.click(await homeButton(/今天 2 個待辦/))
    const dialog = within(screen.getByRole("dialog", { name: "接下來 7 天" }))

    expect(dialog.getByText("發到 Discord・launcher 開著時")).toBeVisible()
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
    await user.click(await homeButton(/發送提醒已關閉/))

    expect(screen.getByText("發送提醒已關閉，下面的時間都不會發。")).toBeVisible()
  })

  it("設定和接下來 7 天互相打開時不會一直疊上去", async () => {
    seed({ hasFile: true, enabled: true })
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)

    await view.user.click(manage.getByRole("button", { name: "接下來 7 天" }))

    expect(screen.getByRole("dialog", { name: "接下來 7 天" })).toBeVisible()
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
      saved = Object.assign(new State(), saved, { hasFile: true, fileName: "reminders.json", chosenOn: "2026-12-14" })
      return goodCheck()
    }) as unknown as typeof RemindersService.Choose)
    const view = await renderHome()
    await view.user.click(
      within((await screen.findByText("每天整理待辦，活動到點提醒你")).closest<HTMLElement>(".panel")!).getByRole("button", { name: "設定" }),
    )
    const manage = remindersSection()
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

  it("沒選過檔時可以直接用預設清單，之後不用確認就能更新", async () => {
    seed({ hasFile: false }, { check: goodCheck({ channel: Channel.ChannelWindows }) })
    reminders.UsePreset.mockImplementation((async () => {
      saved = Object.assign(new State(), saved, { hasFile: true, fileName: "preset.json", chosenOn: "2026-12-22", preset: true })
      return goodCheck({ channel: Channel.ChannelWindows })
    }) as unknown as typeof RemindersService.UsePreset)
    const view = await renderHome()
    await view.user.click(
      within((await screen.findByText("每天整理待辦，活動到點提醒你")).closest<HTMLElement>(".panel")!).getByRole("button", { name: "設定" }),
    )
    const manage = remindersSection()
    expect(reminders.UsePreset).not.toHaveBeenCalled()

    await view.user.click(manage.getByRole("button", { name: "使用預設清單" }))

    expect(await manage.findByText("預設清單")).toBeVisible()
    expect(manage.getByText("12/22 更新")).toBeVisible()
    expect(manage.getByText(/想發到 Discord.*之後更新行事曆，Discord 設定會保留/)).toBeVisible()
    expect(manage.getByRole("button", { name: "接下來 7 天" })).toBeVisible()
    expect(manage.getByText("已套用最新的預設清單")).toBeInTheDocument()
    expect(reminders.SetEnabled).not.toHaveBeenCalled()

    await view.user.click(manage.getByRole("button", { name: "更新行事曆" }))
    await waitFor(() => expect(reminders.UsePreset).toHaveBeenCalledTimes(2))
  })

  it("用自己的檔案時，更新行事曆先確認才換掉", async () => {
    seed({ hasFile: true, enabled: true })
    reminders.UsePreset.mockResolvedValue(goodCheck())
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)

    await view.user.click(manage.getByRole("button", { name: "更新行事曆…" }))
    const dialog = screen.getByRole("dialog", { name: "更新成最新的預設清單？" })
    expect(dialog).toHaveTextContent("Discord 頻道和要標記的身分組會保留")
    await view.user.click(within(dialog).getByRole("button", { name: "取消" }))
    expect(reminders.UsePreset).not.toHaveBeenCalled()

    await view.user.click(manage.getByRole("button", { name: "更新行事曆…" }))
    await view.user.click(screen.getByRole("button", { name: "更新" }))
    await waitFor(() => expect(reminders.UsePreset).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole("dialog", { name: "更新成最新的預設清單？" })).toBeNull()
  })

  it("更新行事曆失敗時說明原因，不合格時列出問題", async () => {
    seed({ hasFile: true, enabled: true, preset: true })
    reminders.UsePreset.mockRejectedValueOnce(new Error("reminders: could not download the preset: status 404"))
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)

    await view.user.click(manage.getByRole("button", { name: "更新行事曆" }))
    expect(await manage.findByRole("alert")).toHaveTextContent("行事曆沒有更新：下載不到最新的預設清單，請確認網路後再試一次")

    reminders.UsePreset.mockResolvedValueOnce(new CheckResult({ errors: ["設定檔：new 不是允許的欄位"] }))
    await view.user.click(manage.getByRole("button", { name: "更新行事曆" }))
    expect(await manage.findByText("設定檔：new 不是允許的欄位")).toBeVisible()
    expect(manage.getByRole("alert")).toHaveTextContent("目前仍使用原本的設定。可能是 launcher 的版本太舊")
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
    const manage = await openManage(view, "設定")

    expect(manage.getByText("先使用預設清單或選擇設定檔")).toBeVisible()
  })

  it("選過檔案後仍然可以開啟 reminders 網頁", async () => {
    seed({ hasFile: true, enabled: true })
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)
    await view.user.click(await manage.findByRole("button", { name: "開啟 reminders 網頁" }))

    expect(reminders.OpenEditor).toHaveBeenCalledOnce()
  })

  it("設定檔有問題時，提示裡可以直接開啟網頁，打不開會說明", async () => {
    seed({ hasFile: true, enabled: true }, { check: new CheckResult({ ok: false, errors: ["第 2 個提醒沒有名稱"] }) })
    reminders.OpenEditor.mockRejectedValue(new Error("壞了"))
    const view = await renderHome()
    const manage = await openManage(view, /遊戲重置提醒/)
    const problems = await manage.findByRole("alert")
    expect(problems).toHaveTextContent("目前的設定檔有 1 個問題")
    await view.user.click(within(problems).getByRole("button", { name: "開啟網頁修正" }))

    expect(await manage.findByText(/網頁沒有打開/)).toBeVisible()
  })

  it("launcher 存的設定檔不見時，再打開會請使用者重新選擇，不寫 0 個問題", async () => {
    seed({ hasFile: true, enabled: true })
    const view = await renderHome()
    await homeButton(/今天 2 個待辦/)
    saved = Object.assign(new State(), saved, { hasFile: false })
    const manage = await openManage(view, /今天 2 個待辦/)

    expect(await manage.findByText("launcher 存的設定檔複本不見了，請重新選擇，或使用預設清單。")).toBeVisible()
    expect(manage.getByRole("button", { name: "選擇設定檔…" })).toBeVisible()
    expect(manage.getByText("重新選擇設定檔後才會發送。")).toBeVisible()
    expect(manage.queryByText(/個問題/)).toBeNull()
  })

  it("launcher 存的設定檔不見時，首頁就算收起過卡片也會提示", async () => {
    seed({ hasFile: false, enabled: true, cardHidden: true, fileName: "reminders.json" })
    const view = await renderHome()
    await view.user.click(await homeButton("重新選擇"))

    expect(remindersSection().getByRole("heading", { name: "設定檔" })).toBeVisible()
  })

  it("launcher 存的設定檔不見時，仍然可以關掉提醒，收起過的卡片就不再提示", async () => {
    seed({ hasFile: false, enabled: true, cardHidden: true, fileName: "reminders.json" })
    const view = await renderHome()
    await view.user.click(await homeButton("重新選擇"))
    await view.user.click(remindersSection().getByRole("switch"))

    expect(reminders.SetEnabled).toHaveBeenCalledWith(false)
    await waitFor(() => expect(document.getElementById("reminder-card")).toBeNull())
  })

  it("launcher 存的設定檔不見時，接下來 7 天帶到設定重新選擇", async () => {
    seed({ hasFile: false, enabled: true, fileName: "reminders.json" })
    const view = await renderHome()
    await view.user.click(await homeButton("遊戲重置提醒"))
    await view.user.click(within(screen.getByRole("dialog", { name: "接下來 7 天" })).getByRole("button", { name: "到設定重新選擇" }))

    expect(remindersSection().getByRole("heading", { name: "設定檔" })).toBeVisible()
  })

  it("檢查沒通過但沒有列出問題時，不寫 0 個問題", async () => {
    seed({ hasFile: true, enabled: true }, { check: new CheckResult({ ok: false, errors: [] }) })
    const view = await renderHome()
    const manage = await openManage(view, "遊戲重置提醒")

    expect(await manage.findByRole("button", { name: "重新選擇…" })).toBeVisible()
    expect(manage.queryByText(/個問題/)).toBeNull()
  })

  it("關著時不能測試 Discord，開啟後可以，結果寫在按鈕下面", async () => {
    seed({ hasFile: true, enabled: false })
    reminders.SendTest.mockResolvedValue(new TestResult({ ok: true, channel: Channel.ChannelDiscord }))
    const view = await renderHome()
    const manage = await openManage(view, /提醒已關閉/)
    expect(manage.getByRole("button", { name: "發送測試訊息" })).toBeDisabled()
    expect(manage.getByText("開啟「發送提醒」後才能測試")).toBeVisible()

    await view.user.click(manage.getByRole("switch", { name: "發送提醒" }))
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

    await view.user.click(manage.getByRole("switch", { name: "發送提醒" }))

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

const ownTasks = { owner: TaskOwner.TasksLauncher, count: 2, times: ["00:00", "20:00"] }
const foreignTasks = { owner: TaskOwner.TasksOther, count: 3, times: ["00:00", "20:00", "22:00"], script: "D:\\r\\send.ps1" }
const own = new Tasks(ownTasks)
const foreign = new Tasks(foreignTasks)
const locked = new Tasks({ ...foreignTasks, locked: true })

function show(tasks: Tasks, check = goodCheck()) {
  reminders.Overview.mockResolvedValue(new Overview({ check, tasks }))
}

describe("安裝到 Windows", () => {
  it("確認後才安裝，視窗先寫會建立幾個排程", async () => {
    seed({ hasFile: true, enabled: true })
    reminders.InstallTasks.mockImplementation((async () => {
      saved = Object.assign(new State(), saved, { enabled: false, scheduled: true })
      show(own)
      return new ApplyResult({ ok: true, tasks: 2 })
    }) as unknown as typeof RemindersService.InstallTasks)
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)

    await view.user.click(manage.getByRole("radio", { name: "Windows 排程" }))
    const dialog = within(screen.getByRole("dialog", { name: "改用 Windows 排程？" }))
    expect(dialog.getByText(/建立 2 個排程（00:00、20:00）/)).toBeVisible()
    expect(dialog.getByText(/刪掉 launcher 不會移除排程/)).toBeVisible()
    expect(dialog.getByRole("button", { name: "取消" })).toHaveFocus()
    expect(reminders.InstallTasks).not.toHaveBeenCalled()

    await view.user.click(dialog.getByRole("button", { name: "建立 2 個排程" }))

    expect(reminders.InstallTasks).toHaveBeenCalledWith(TaskOwner.TasksNone)
    expect(await manage.findByText(/已安裝 2 個排程（00:00、20:00）/)).toBeVisible()
    expect(screen.queryByRole("dialog", { name: "改用 Windows 排程？" })).toBeNull()
    expect(manage.getByRole("switch", { name: "發送提醒" })).toBeChecked()
    expect(manage.getByRole("switch", { name: "發送提醒" })).toBeEnabled()
    expect(manage.getByRole("radio", { name: "Windows 排程" })).toBeChecked()
    expect(manage.getByRole("button", { name: "發送測試訊息" })).toBeEnabled()
  })

  it.each([
    ["還在讀取", () => new Promise<Overview>(() => undefined), "讀取中…"],
    ["讀取失敗", () => Promise.reject(new Error("reminders: script gave no usable result")), "讀不到提醒設定，點開可以重試。"],
  ])("排程已安裝但%s時，不會說提醒已關閉", async (_name, read, text) => {
    seed({ hasFile: true, enabled: false, scheduled: true })
    reminders.Overview.mockImplementation(read as unknown as typeof RemindersService.Overview)
    const view = await renderHome()

    expect(await screen.findByText(text)).toBeVisible()
    expect(screen.queryByText("提醒已關閉")).toBeNull()
    const manage = await openManage(view, /遊戲重置提醒/)
    expect(manage.getByRole("switch")).toBeDisabled()
    expect(manage.getByText("還沒讀到 Windows 排程的狀態。")).toBeVisible()
  })

  it("沒有權限時帶到 launcher 自己的移除步驟", async () => {
    seed({ hasFile: true, enabled: true })
    reminders.InstallTasks.mockRejectedValue(new Error("reminders: tasks need an administrator to remove"))
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)
    await view.user.click(manage.getByRole("radio", { name: "Windows 排程" }))
    await view.user.click(screen.getByRole("button", { name: "建立 2 個排程" }))
    await view.user.click(await screen.findByRole("button", { name: "怎麼移除" }))

    expect(screen.getByRole("dialog", { name: "這些排程要用系統管理員身分移除" })).toBeVisible()
  })

  it("取消不做任何事", async () => {
    seed({ hasFile: true, enabled: true })
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)
    await view.user.click(manage.getByRole("radio", { name: "Windows 排程" }))

    await view.user.click(screen.getByRole("button", { name: "取消" }))

    expect(screen.queryByRole("dialog", { name: "改用 Windows 排程？" })).toBeNull()
    expect(reminders.InstallTasks).not.toHaveBeenCalled()
  })

  it("腳本拒絕時照原文列出，視窗留著", async () => {
    seed({ hasFile: true, enabled: true })
    reminders.InstallTasks.mockResolvedValue(new ApplyResult({ ok: false, errors: ["寫入快照失敗"] }))
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)
    await view.user.click(manage.getByRole("radio", { name: "Windows 排程" }))
    await view.user.click(screen.getByRole("button", { name: "建立 2 個排程" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("安裝沒有完成寫入快照失敗")
    expect(screen.getByRole("dialog", { name: "改用 Windows 排程？" })).toBeVisible()
  })

  it.each([
    ["設定檔不合格", new CheckResult({ errors: ["壞了"] }), "設定檔沒有問題後才能用 Windows 排程。"],
    ["沒有任何時間", goodCheck({ times: [] }), "設定檔裡沒有還會再發的提醒，沒有排程可以建立。"],
  ])("%s時不能安裝並說明", async (_name, check, text) => {
    seed({ hasFile: true, enabled: true })
    show(new Tasks({ owner: TaskOwner.TasksNone }), check)
    const view = await renderHome()
    const manage = await openManage(view, /遊戲重置提醒|今天 2 個待辦/)

    expect(await manage.findByText(text)).toBeVisible()
    expect(manage.getByRole("radio", { name: "Windows 排程" })).toBeDisabled()
  })

  it("關掉發送提醒時，移除排程且之後不發", async () => {
    seed({ hasFile: true, enabled: false, scheduled: true }, { tasks: own })
    reminders.RemoveTasks.mockImplementation((async () => {
      saved = Object.assign(new State(), saved, { scheduled: false })
      show(new Tasks({ owner: TaskOwner.TasksNone }))
      return new RemoveResult({ ok: true, removed: 2 })
    }) as unknown as typeof RemindersService.RemoveTasks)
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)
    await view.user.click(manage.getByRole("switch", { name: "發送提醒" }))
    const dialog = within(screen.getByRole("dialog", { name: "停止發送提醒？" }))
    expect(dialog.getByText("之後不會再發提醒。")).toBeVisible()
    expect(reminders.RemoveTasks).not.toHaveBeenCalled()
    await view.user.click(dialog.getByRole("button", { name: "移除排程並停止發送" }))

    expect(reminders.RemoveTasks).toHaveBeenCalledWith(TaskOwner.TasksLauncher, false)
    await waitFor(() => expect(manage.getByRole("switch", { name: "發送提醒" })).not.toBeChecked())
    expect(reminders.SetEnabled).not.toHaveBeenCalled()
  })

  it.each([
    ["關著", false],
    ["開著", true],
  ])("別的地方裝的排程在發、發送提醒%s時，不說 launcher 會發", async (_name, enabled) => {
    seed({ hasFile: true, enabled }, { tasks: foreign })
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)

    expect(await manage.findByText(/從別的地方裝的提醒排程/)).toBeVisible()
    expect(manage.queryAllByText("launcher 不會發。電腦上別的提醒排程照樣會發。")).toHaveLength(enabled ? 0 : 1)
    expect(manage.queryByText(/不會發任何提醒/)).toBeNull()
    expect(manage.queryByText(/launcher 開著時才發/)).toBeNull()
  })

  it("關著時不叫人去選不能選的發送方式", async () => {
    seed({ hasFile: true, enabled: false })
    const view = await renderHome()
    const manage = await openManage(view, /發送提醒已關閉/)

    expect(manage.getByRole("radio", { name: "Windows 排程" })).toBeDisabled()
    expect(manage.queryByText(/選「Windows 排程」/)).toBeNull()
  })

  it("取消停止發送時，排程和開關都不變", async () => {
    seed({ hasFile: true, enabled: false, scheduled: true }, { tasks: own })
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)
    await view.user.click(manage.getByRole("switch", { name: "發送提醒" }))
    await view.user.click(screen.getByRole("button", { name: "取消" }))

    expect(reminders.RemoveTasks).not.toHaveBeenCalled()
    expect(manage.getByRole("switch", { name: "發送提醒" })).toBeChecked()
    expect(manage.getByRole("radio", { name: "Windows 排程" })).toBeChecked()
  })

  it("從 Windows 移除後改回 launcher 開著時發", async () => {
    seed({ hasFile: true, enabled: false, scheduled: true }, { tasks: own })
    reminders.RemoveTasks.mockImplementation((async () => {
      saved = Object.assign(new State(), saved, { enabled: true, scheduled: false })
      show(new Tasks({ owner: TaskOwner.TasksNone }))
      return new RemoveResult({ ok: true, removed: 2 })
    }) as unknown as typeof RemindersService.RemoveTasks)
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)
    await view.user.click(manage.getByRole("radio", { name: "launcher 開著時" }))
    await view.user.click(within(screen.getByRole("dialog", { name: "改回 launcher 開著時發送？" })).getByRole("button", { name: "移除 2 個排程" }))

    expect(reminders.RemoveTasks).toHaveBeenCalledWith(TaskOwner.TasksLauncher, true)
    await waitFor(() => expect(manage.getByRole("radio", { name: "launcher 開著時" })).toBeChecked())
    expect(manage.getByRole("switch", { name: "發送提醒" })).toBeChecked()
    expect(manage.getByText(/launcher 開著時才發，關掉的期間不會發/)).toBeVisible()
  })

  it("排程是舊的設定時，首頁可以直接重新安裝", async () => {
    seed({ hasFile: true, enabled: false, scheduled: true }, { tasks: new Tasks({ ...ownTasks, stale: true }) })
    const { user } = await renderHome()

    expect(await screen.findByText(/Windows 排程還沒更新/)).toBeVisible()
    await user.click(await homeButton("重新安裝…"))

    expect(within(screen.getByRole("dialog", { name: "重新安裝 Windows 排程？" })).getByText(/先移除現有的 2 個排程/)).toBeVisible()
  })

  it("別的地方裝的排程，確認後移除並改由 launcher 發送", async () => {
    seed({ hasFile: true, enabled: true }, { tasks: foreign })
    reminders.RemoveTasks.mockResolvedValue(new RemoveResult({ ok: true, removed: 3 }))
    const view = await renderHome()
    const user = view.user
    const manage = await openManage(view, /今天 2 個待辦/)
    await user.click(manage.getByRole("button", { name: "改由 launcher 發送…" }))
    const dialog = within(screen.getByRole("dialog", { name: "改由 launcher 發送？" }))
    expect(dialog.getByText("D:\\r\\send.ps1")).toBeVisible()
    expect(dialog.getByText(/有 3 個從別的地方裝的提醒排程（00:00、20:00、22:00）/)).toBeVisible()

    await user.click(dialog.getByRole("button", { name: "移除並改由 launcher 發送" }))

    expect(reminders.RemoveTasks).toHaveBeenCalledWith(TaskOwner.TasksOther, true)
  })

  it("直接安裝會取代別的地方裝的排程時，視窗會說", async () => {
    seed({ hasFile: true, enabled: true }, { tasks: foreign })
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)
    await view.user.click(manage.getByRole("radio", { name: "Windows 排程" }))

    expect(screen.getByText(/會取代從別的地方裝的 3 個提醒排程/)).toBeVisible()
  })

  it("刪不掉的排程只說明步驟，重新檢查沒問題後關閉", async () => {
    seed({ hasFile: true, enabled: true }, { tasks: locked })
    const view = await renderHome()
    const user = view.user
    const manage = await openManage(view, /今天 2 個待辦/)
    await user.click(manage.getByRole("button", { name: "怎麼處理" }))
    const dialog = within(screen.getByRole("dialog", { name: "這些排程要用系統管理員身分移除" }))
    await user.click(dialog.getByRole("button", { name: "複製" }))
    expect(Clipboard.SetText).toHaveBeenCalledWith(REMOVE_TASKS_COMMAND)

    await user.click(dialog.getByRole("button", { name: "重新檢查" }))
    expect(await dialog.findByText("還有 3 個排程刪不掉，照步驟再做一次。")).toBeVisible()

    show(new Tasks({ owner: TaskOwner.TasksNone }))
    await user.click(dialog.getByRole("button", { name: "重新檢查" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "這些排程要用系統管理員身分移除" })).toBeNull())
    expect(reminders.RemoveTasks).not.toHaveBeenCalled()
  })

  it("有刪不掉的排程時，不能選 Windows 排程，帶到處理步驟", async () => {
    seed({ hasFile: true, enabled: true }, { tasks: locked })
    const view = await renderHome()
    const manage = await openManage(view, /今天 2 個待辦/)
    expect(manage.getByRole("radio", { name: "Windows 排程" })).toBeDisabled()

    await view.user.click(manage.getByRole("button", { name: "怎麼處理" }))

    expect(screen.getByRole("dialog", { name: "這些排程要用系統管理員身分移除" })).toBeVisible()
    expect(screen.getByRole("button", { name: "關閉" })).toHaveFocus()
  })

  it("設定檔不見但排程還在時，仍然可以移除", async () => {
    seed({ hasFile: false, cardHidden: true, scheduled: true }, { tasks: own, check: new CheckResult() })
    const view = await renderHome()
    const manage = await openManage(view, "設定")
    await view.user.click(await manage.findByRole("switch", { name: "發送提醒" }))

    expect(within(screen.getByRole("dialog", { name: "停止發送提醒？" })).getByText("之後不會再發提醒。")).toBeVisible()
  })

  it("接下來 7 天寫由 Windows 排程發送", async () => {
    seed({ hasFile: true, enabled: false, scheduled: true }, { tasks: own })
    const { user } = await renderHome()
    await user.click(await homeButton(/今天 2 個待辦/))

    expect(screen.getByText("發到 Discord・Windows 排程")).toBeVisible()
    expect(screen.getByText(/登入 Windows 時就會發，不用開 launcher/)).toBeVisible()
  })
})

describe("設定頁的提醒標題列", () => {
  it("還沒讀到腳本結果時不先說正在發送", () => {
    const state = new State({ hasFile: true, fileName: "reminders.json", enabled: true })

    expect(remindersValue(state, undefined, false)).toEqual({ text: "讀取中…" })
    expect(remindersValue(state, undefined, true)).toEqual({ text: "讀不到設定", isWarning: true })
  })

  const other = { owner: TaskOwner.TasksOther, count: 3 }
  const installed = { owner: TaskOwner.TasksLauncher, count: 3 }

  it.each<[string, Partial<State>, Partial<Tasks>, Partial<CheckResult>, boolean]>([
    ["還沒設定", { hasFile: false, fileName: "" }, {}, {}, false],
    ["設定檔不見了", { hasFile: false }, {}, {}, true],
    ["設定檔有問題", { enabled: true }, {}, { ok: false }, true],
    ["launcher 開著時發", { enabled: true }, {}, {}, false],
    ["不發送", {}, {}, {}, false],
    ["Windows 排程發送", { scheduled: true }, installed, {}, false],
    ["Windows 排程要重新安裝", { scheduled: true }, { ...installed, stale: true }, {}, true],
    ["由別的排程發送", {}, other, {}, false],
    ["有刪不掉的排程", {}, { ...other, locked: true }, {}, true],
  ])("%s", (text, state, tasks, check, isWarning) => {
    const overview = new Overview({ check: goodCheck(check), tasks: new Tasks({ owner: TaskOwner.TasksNone, ...tasks }) })
    const value = remindersValue(new State({ hasFile: true, fileName: "reminders.json", ...state }), overview, false)

    expect(value).toEqual(isWarning ? { text, isWarning } : { text })
  })
})
