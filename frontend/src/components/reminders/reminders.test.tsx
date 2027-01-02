import { screen, waitFor, within } from "@testing-library/react"
import { Dialogs } from "@wailsio/runtime"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Service as AlertSoundService } from "@bindings/alertsound"
import { Account, LoginInfo, LoginService } from "@bindings/beanfun"
import { LauncherService } from "@bindings/launcher"
import { MapleService } from "@bindings/maple"
import {
  Channel,
  CheckResult,
  Chosen,
  Counts,
  Discord,
  Event as ReminderEvent,
  EventDate,
  ListKind,
  Overview,
  PreviewEntry,
  PreviewKind,
  Service as RemindersService,
  State,
  TaskOwner,
  Tasks,
  TestResult,
} from "@bindings/reminders"
import { Service as SettingsService } from "@bindings/settings"
import App from "@/App"
import { dayOf, remindersValue } from "@/lib/reminders"
import { discordDraftAtom } from "@/state/reminders"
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
    preview: [new PreviewEntry({ date: day(0), time: "00:00", kind: PreviewKind.PreviewTasks, names: ["每日任務", "每週 Boss"] })],
    events: [
      new ReminderEvent({
        name: "Happy Day 加碼",
        time: "20:00",
        dates: [new EventDate({ date: day(1), note: "加倍", lastDay: day(1) })],
      }),
      new ReminderEvent({ name: "週末加碼", time: "20:00", dates: [new EventDate({ date: day(1), lastDay: day(3), until: "20:30" })] }),
    ],
    ...source,
  })
}

let saved: State

const WEBHOOK = "https://discord.com/api/webhooks/1/secret"

function summary(_: string, element: Element | null) {
  return element?.tagName === "P" && element.textContent === "reminders.json・12/14 選取・活動不會自動更新"
}

function seed(state: Partial<State>, overview: Partial<Overview> = {}) {
  const chosen = state.hasFile ? { list: ListKind.ListCustom, hasCustom: true, fileName: "reminders.json", chosenOn: "2026-12-14" } : {}
  saved = new State({ ...chosen, ...state })
  reminders.State.mockImplementation((async () => saved) as unknown as typeof RemindersService.State)
  reminders.Overview.mockResolvedValue(new Overview({ check: goodCheck(), tasks: new Tasks({ owner: TaskOwner.TasksNone }), ...overview }))
  reminders.SetChannel.mockImplementation((async (channel: Channel) => {
    saved = Object.assign(new State(), saved, { channel })
  }) as unknown as typeof RemindersService.SetChannel)
  reminders.Discord.mockResolvedValue(new Discord(state.hasWebhook ? { webhook: WEBHOOK, role: "" } : {}))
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
  const upcoming = screen.queryByRole("dialog", { name: "近期提醒" })
  if (upcoming) await view.user.click(within(upcoming).getByRole("button", { name: "設定" }))
  await screen.findByRole("heading", { name: "設定" })
  const section = remindersSection()
  if (opener === "設定") await view.user.click(section.getByRole("heading", { name: "活動與提醒" }))
  return section
}

function homeButton(name: string | RegExp) {
  return within(document.querySelector<HTMLElement>(".page-stack")!).findByRole("button", { name })
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined)
})

const preset: Partial<State> = { hasFile: true, list: ListKind.ListDefault, fileName: "", chosenOn: "", updatedAt: `${day(0)} 08:10` }

const OFFLINE = "reminders: could not download the preset: timeout"

function change(source: Partial<State>) {
  saved = Object.assign(new State(), saved, source)
}

const foreign = new Tasks({ owner: TaskOwner.TasksOther, count: 3, times: ["00:00", "20:00", "22:00"] })

describe("首頁提醒卡片", () => {
  it("第一次先說明會下載，按顯示清單後才下載並顯示內容", async () => {
    seed({ hasFile: false })
    reminders.UseDefaultList.mockImplementation((async () => change(preset)) as typeof RemindersService.UseDefaultList)
    const { user } = await renderHome()

    expect(await screen.findByText("近期的活動和待辦")).toBeVisible()
    expect(screen.getByText("從 haohow123.github.io 下載清單，之後每天自動更新，不會送出你的任何資料。")).toBeVisible()
    expect(reminders.Overview).not.toHaveBeenCalled()
    expect(reminders.UseDefaultList).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "顯示清單" }))

    const card = await homeButton(/今天的待辦 0\/2/)
    expect(reminders.UseDefaultList).toHaveBeenCalledOnce()
    await waitFor(() => expect(card).toHaveFocus())
  })

  it("同意後沒下載到時說明原因，可以重試", async () => {
    seed({ hasFile: false })
    reminders.UseDefaultList.mockImplementationOnce((async () => {
      change({ list: ListKind.ListDefault, updateError: OFFLINE })
      throw new Error(OFFLINE)
    }) as unknown as typeof RemindersService.UseDefaultList)
    const { user } = await renderHome()
    await user.click(await screen.findByRole("button", { name: "顯示清單" }))

    expect(await screen.findByText("還沒下載到清單")).toBeVisible()
    expect(screen.getByRole("alert")).toHaveTextContent("連不上網路，或清單的網頁暫時有問題")
    reminders.UseDefaultList.mockImplementation((async () => change({ ...preset, updateError: "" })) as typeof RemindersService.UseDefaultList)
    await user.click(screen.getByRole("button", { name: "重試" }))
    expect(await homeButton(/今天的待辦 0\/2/)).toBeVisible()
  })

  it("沒下載到之後按重試，下載期間原因留在卡片上", async () => {
    seed({ hasFile: false, list: ListKind.ListDefault, updateError: OFFLINE })
    reminders.UseDefaultList.mockReturnValue(new Promise(() => undefined) as never)
    const { user } = await renderHome()
    await user.click(await screen.findByRole("button", { name: "重試" }))

    expect(await screen.findByRole("button", { name: "下載中…" })).toBeVisible()
    expect(screen.getByRole("alert")).toHaveTextContent("連不上網路，或清單的網頁暫時有問題")
  })

  it("按不需要會記住並收起卡片，之後可以從設定頁打開", async () => {
    seed({ hasFile: false })
    reminders.SetCardHidden.mockImplementation((async () => change({ cardHidden: true })) as unknown as typeof RemindersService.SetCardHidden)
    const { user } = await renderHome()

    await user.click(await screen.findByRole("button", { name: "不需要" }))

    await waitFor(() => expect(screen.queryByText("近期的活動和待辦")).toBeNull())
    expect(reminders.SetCardHidden).toHaveBeenCalledWith(true)
    await user.click(screen.getByRole("button", { name: "設定" }))
    await user.click(await screen.findByRole("heading", { name: "活動與提醒" }))
    expect(remindersSection().getByRole("button", { name: "顯示預設清單" })).toBeVisible()
  })

  it("自訂清單被拒絕又沒有別的清單時，帶到設定看問題", async () => {
    seed({ hasFile: false, cardHidden: true, refused: ["第 3 項：name 重複"] })
    const { user } = await renderHome()
    expect(await screen.findByText("自訂清單有 1 個問題，沒有套用")).toBeVisible()
    await user.click(document.getElementById("reminder-card")!)

    expect(remindersSection().getByText("第 3 項：name 重複")).toBeVisible()
  })

  it("更新失敗但有舊的清單時，首頁照常顯示，不跳警告", async () => {
    seed({ ...preset, updateError: OFFLINE, refused: ["壞了"] })
    await renderHome()

    expect(await homeButton(/今天的待辦 0\/2/)).toBeVisible()
    expect(screen.queryByText(/沒更新成功|個問題/)).toBeNull()
  })

  it("清單不合格時優先提示", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows }, { check: new CheckResult({ errors: ["壞了"] }) })
    await renderHome()

    expect(await screen.findByText(/清單有問題，提醒不會發送/)).toBeVisible()
    expect(screen.queryByText(/今天的待辦 0\/2/)).toBeNull()
  })

  it("別的地方裝的排程在發時，首頁照常顯示，不跳警告", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows }, { tasks: foreign })
    await renderHome()

    expect(await homeButton(/今天的待辦 0\/2/)).toBeVisible()
    expect(screen.queryByText(/另有/)).toBeNull()
  })

  it.each([
    ["reminders: install.ps1: deelevate: no desktop user to write as", "這次開啟時找不到 Windows 桌面"],
    ["reminders: script gave no usable result", "讀不到提醒設定，點開可以重試"],
  ])("讀取失敗「%s」", async (message, text) => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    reminders.Overview.mockRejectedValue(new Error(message))
    await renderHome()

    expect(await screen.findByText(new RegExp(text))).toBeVisible()
  })

  it("後端說提醒有變時重新讀取", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    await renderHome()
    await homeButton(/今天的待辦 0\/2/)

    reminders.Overview.mockResolvedValue(new Overview({ check: goodCheck({ preview: [], events: [] }) }))
    await emitWailsEvent("reminders:changed")

    expect(await homeButton(/近期沒有提醒/)).toBeVisible()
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
    seed({ hasFile: true, channel: Channel.ChannelWindows }, { tasks: foreign })
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    expect(await manage.findByText(/另有 3 個提醒排程在發/)).toBeVisible()

    reminders.Overview.mockResolvedValue(new Overview({ check: goodCheck({ preview: [], events: [] }), tasks: new Tasks({ owner: TaskOwner.TasksNone }) }))
    later(11_000)
    await emitWailsEvent("common:WindowFocus")

    await waitFor(() => expect(manage.queryByText(/另有 3 個提醒排程在發/)).toBeNull())
    await view.user.click(screen.getByRole("button", { name: "返回" }))
    expect(await homeButton(/近期沒有提醒/)).toBeVisible()
  })

  it("剛讀過就切回視窗，不重跑腳本", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    await renderHome()
    await homeButton(/今天的待辦 0\/2/)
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

describe("近期提醒", () => {
  it("設定和近期提醒互相打開時不會一直疊上去", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)

    await view.user.click(manage.getByRole("button", { name: "近期提醒" }))

    expect(screen.getByRole("dialog", { name: "近期提醒" })).toBeVisible()
  })
})

describe("近期提醒只列內容，不寫清單和發送的狀態", () => {
  it.each<[string, Partial<State>, Partial<Overview>]>([
    ["正常發送", { ...preset, channel: Channel.ChannelWindows }, {}],
    ["關著", { ...preset, channel: Channel.ChannelOff }, {}],
    ["別處的排程在發", { ...preset, channel: Channel.ChannelWindows }, { tasks: foreign }],
    ["還沒填 webhook", { ...preset, channel: Channel.ChannelDiscord }, {}],
    ["清單沒更新成功", { ...preset, updateError: OFFLINE }, {}],
    ["新選的檔案有問題", { hasFile: true, refused: ["a", "b"] }, {}],
  ])("%s", async (_, state, overview) => {
    seed(state, overview)
    const { user } = await renderHome()
    await user.click(await homeButton(/今天的待辦 0\/2/))
    const dialog = within(screen.getByRole("dialog", { name: "近期提醒" }))

    expect(dialog.getByText("週末加碼")).toBeVisible()
    expect(dialog.queryByText(/排程|webhook|launcher|更新|清單|不提醒|通知/)).toBeNull()
  })
})

describe("清單設定", () => {
  it("沒有清單時，選檔成功後顯示檔案，但不會自己開啟提醒", async () => {
    seed({ hasFile: false, cardHidden: true })
    vi.mocked(Dialogs.OpenFile).mockResolvedValue("C:\\r\\reminders.json")
    reminders.Choose.mockImplementation((async () => {
      change({ hasFile: true, list: ListKind.ListCustom, hasCustom: true, fileName: "reminders.json", chosenOn: "2026-12-14" })
      return new Chosen({ check: goodCheck() })
    }) as unknown as typeof RemindersService.Choose)
    const view = await renderHome()
    const manage = await openManage(view, "設定")
    expect(manage.getByText("還沒有清單。")).toBeVisible()
    expect(manage.getByText(/從 haohow123.github.io 下載/)).toBeVisible()
    expect(manage.queryByRole("radio", { name: "預設清單" })).toBeNull()
    expect(manage.getByRole("radio", { name: "Windows 通知" })).toBeDisabled()
    expect(manage.getByText("有清單後才會發送。")).toBeVisible()

    await view.user.click(manage.getByRole("button", { name: "選擇自訂清單…" }))

    expect(await manage.findByText(summary)).toBeVisible()
    expect(manage.getByRole("radio", { name: "自訂清單" })).toBeChecked()
    expect(manage.getByRole("radio", { name: "關" })).toBeChecked()
    expect(reminders.SetChannel).not.toHaveBeenCalled()
  })

  it("新檔不合格時照原文列出問題，說明仍用原本的清單", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    vi.mocked(Dialogs.OpenFile).mockResolvedValue("C:\\r\\bad.json")
    const errors = ["第 3 項：time 格式必須是 HH:mm", "第 5 項：name 重複"]
    reminders.Choose.mockImplementation((async () => {
      change({ refused: errors })
      return new Chosen({ check: new CheckResult({ errors }) })
    }) as unknown as typeof RemindersService.Choose)
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)

    await view.user.click(manage.getByRole("button", { name: "重新選擇…" }))

    const alert = await manage.findByRole("alert")
    expect(alert).toHaveTextContent("新選的檔案有 2 個問題，沒有套用")
    expect(
      within(alert)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(errors)
    expect(alert).toHaveTextContent("目前仍使用原本的清單")
  })

  it("預設清單寫更新時間，可以立即更新，不用確認", async () => {
    seed(preset)
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)

    expect(manage.getByRole("radio", { name: "預設清單" })).toBeChecked()
    expect(manage.getByText((_, el) => el?.tagName === "P" && el.textContent === "今天 08:10 更新・12 個待辦・2 個活動")).toBeVisible()
    await view.user.click(manage.getByRole("button", { name: "立即更新" }))
    expect(reminders.UseDefaultList).toHaveBeenCalledOnce()
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("更新失敗時說明原因，內容照常可看，可以重試", async () => {
    seed({ ...preset, updateError: OFFLINE })
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)

    expect(manage.getByRole("alert")).toHaveTextContent("清單是今天 08:10 的，這次沒更新成功")
    expect(manage.getByRole("button", { name: "近期提醒" })).toBeVisible()
    await view.user.click(manage.getByRole("button", { name: "重試" }))
    expect(reminders.UseDefaultList).toHaveBeenCalledOnce()
  })

  it("停用後回到還沒有清單，提醒的選項保留", async () => {
    seed({ ...preset, channel: Channel.ChannelWindows })
    reminders.StopDefaultList.mockImplementation((async () =>
      change({ hasFile: false, list: ListKind.ListNone, updatedAt: "", cardHidden: true })) as typeof RemindersService.StopDefaultList)
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    await view.user.click(manage.getByRole("button", { name: "停用" }))

    expect(await manage.findByText("還沒有清單。")).toBeVisible()
    expect(manage.getByRole("radio", { name: "Windows 通知" })).toBeChecked()
    for (const name of ["關", "Windows 通知", "Discord"]) expect(manage.getByRole("radio", { name })).toBeDisabled()
    expect(manage.queryByRole("button", { name: /測試/ })).toBeNull()
    await waitFor(() => expect(document.getElementById("reminder-list")).toHaveFocus())
  })

  it("選自訂清單：存過就直接切，沒存過就開選檔視窗，取消後留在預設清單", async () => {
    seed({ ...preset, hasCustom: true })
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    await view.user.click(manage.getByRole("radio", { name: "自訂清單" }))
    await waitFor(() => expect(reminders.UseCustomList).toHaveBeenCalledOnce())
    expect(Dialogs.OpenFile).not.toHaveBeenCalled()

    change({ hasCustom: false })
    await emitWailsEvent("reminders:changed")
    await manage.findByText(/再選「自訂清單」/)
    vi.mocked(Dialogs.OpenFile).mockRejectedValue(new Error("cancelled by user"))
    await view.user.click(manage.getByRole("radio", { name: "自訂清單" }))
    await waitFor(() => expect(reminders.NoteDialogCancelled).toHaveBeenCalled())
    expect(reminders.UseCustomList).toHaveBeenCalledOnce()
    expect(manage.getByRole("radio", { name: "預設清單" })).toBeChecked()
  })

  it("從自訂清單換成預設清單前寫明會下載，換不成時留在自訂清單並說明", async () => {
    seed({ hasFile: true })
    reminders.UseDefaultList.mockRejectedValue(new Error(OFFLINE))
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    expect(manage.getByRole("group", { name: "清單" })).toHaveAccessibleDescription(/從 haohow123.github.io 下載/)

    await view.user.click(manage.getByRole("radio", { name: "預設清單" }))

    expect(await manage.findByRole("alert")).toHaveTextContent("預設清單沒有套用：連不上網路")
    expect(manage.getByRole("radio", { name: "自訂清單" })).toBeChecked()
  })

  it("取消選檔不做任何事", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    vi.mocked(Dialogs.OpenFile).mockRejectedValue(new Error("cancelled by user"))
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)

    await view.user.click(manage.getByRole("button", { name: "重新選擇…" }))

    await waitFor(() => expect(reminders.NoteDialogCancelled).toHaveBeenCalled())
    expect(reminders.Choose).not.toHaveBeenCalled()
    expect(manage.queryByRole("alert")).toBeNull()
  })

  it("選過檔案後仍然可以開啟 reminders 網頁", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    await view.user.click(await manage.findByRole("button", { name: "開啟 reminders 網頁" }))

    expect(reminders.OpenEditor).toHaveBeenCalledOnce()
  })

  it("清單有問題時，提示裡可以直接開啟網頁，打不開會說明", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows }, { check: new CheckResult({ ok: false, errors: ["第 2 個提醒沒有名稱"] }) })
    reminders.OpenEditor.mockRejectedValue(new Error("壞了"))
    const view = await renderHome()
    const manage = await openManage(view, /活動與提醒/)
    const problems = await manage.findByRole("alert")
    expect(problems).toHaveTextContent("目前的清單有 1 個問題")
    await view.user.click(within(problems).getByRole("button", { name: "開啟網頁修正" }))

    expect(await manage.findByText(/網頁沒有打開/)).toBeVisible()
  })

  it("launcher 存的清單不見時，再打開會請使用者重新選擇，不寫 0 個問題", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    const view = await renderHome()
    await homeButton(/今天的待辦 0\/2/)
    saved = Object.assign(new State(), saved, { hasFile: false, hasCustom: false })
    const manage = await openManage(view, /今天的待辦 0\/2/)

    expect(await manage.findByText("launcher 存的自訂清單不見了，請重新選擇，或改用預設清單。")).toBeVisible()
    expect(manage.getByRole("button", { name: "重新選擇…" })).toBeVisible()
    expect(manage.getByText("有清單後才會發送。")).toBeVisible()
    expect(manage.queryByText(/個問題/)).toBeNull()
  })

  it("launcher 存的清單不見時，首頁就算收起過卡片也會提示", async () => {
    seed({ hasFile: false, channel: Channel.ChannelWindows, cardHidden: true, list: ListKind.ListCustom, fileName: "reminders.json" })
    const view = await renderHome()
    await view.user.click(await homeButton("重新選擇"))

    expect(remindersSection().getByRole("heading", { name: "清單" })).toBeVisible()
  })

  it("launcher 存的清單不見時，仍然可以關掉提醒，收起過的卡片就不再提示", async () => {
    seed({ hasFile: false, channel: Channel.ChannelWindows, cardHidden: true, list: ListKind.ListCustom, fileName: "reminders.json" })
    const view = await renderHome()
    await view.user.click(await homeButton("重新選擇"))
    await view.user.click(remindersSection().getByRole("radio", { name: "關" }))

    expect(reminders.SetChannel).toHaveBeenCalledWith(Channel.ChannelOff)
    await waitFor(() => expect(document.getElementById("reminder-card")).toBeNull())
  })

  it("launcher 存的清單不見時，近期提醒帶到設定重新選擇", async () => {
    seed({ hasFile: false, channel: Channel.ChannelWindows, list: ListKind.ListCustom, fileName: "reminders.json" })
    const view = await renderHome()
    await view.user.click(await homeButton("活動與提醒"))
    await view.user.click(within(screen.getByRole("dialog", { name: "近期提醒" })).getByRole("button", { name: "到設定重新選擇" }))

    expect(remindersSection().getByRole("heading", { name: "清單" })).toBeVisible()
  })

  it("檢查沒通過但沒有列出問題時，不寫 0 個問題", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows }, { check: new CheckResult({ ok: false, errors: [] }) })
    const view = await renderHome()
    const manage = await openManage(view, "活動與提醒")

    expect(await manage.findByRole("button", { name: "重新選擇…" })).toBeVisible()
    expect(manage.queryByText(/個問題/)).toBeNull()
  })

  it("腳本跑不起來時仍然可以關掉提醒", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    reminders.Overview.mockRejectedValue(new Error("reminders: script gave no usable result"))
    const view = await renderHome()
    const manage = await openManage(view, /活動與提醒/)

    await view.user.click(manage.getByRole("radio", { name: "關" }))

    expect(reminders.SetChannel).toHaveBeenCalledWith(Channel.ChannelOff)
    await waitFor(() => expect(manage.getByRole("radio", { name: "關" })).toBeChecked())
  })
})

describe("只在 launcher 開著時發", () => {
  const removedText = "launcher 不再用 Windows 排程發提醒，已移除之前裝的 3 個排程。之後 launcher 開著時才會發。"

  it("升級後移除了舊排程時，首頁說明一次", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows, tasksRemoved: 3 })
    reminders.DismissTasksRemoved.mockImplementation((async () => {
      saved = Object.assign(new State(), saved, { tasksRemoved: 0 })
    }) as unknown as typeof RemindersService.DismissTasksRemoved)
    const { user } = await renderHome()

    expect(await screen.findByText(removedText)).toBeVisible()
    await user.click(await homeButton("知道了"))

    expect(reminders.DismissTasksRemoved).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.queryByText(removedText)).toBeNull())
    expect(await homeButton(/今天的待辦 0\/2/)).toBeVisible()
  })

  it("知道了存不成功時，說明留著並顯示錯誤", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows, tasksRemoved: 3 })
    reminders.DismissTasksRemoved.mockRejectedValue(new Error("settings: not saved: disk full"))
    const { user } = await renderHome()
    await user.click(await homeButton("知道了"))

    expect(await screen.findByRole("alert")).toHaveTextContent("設定沒有存成功，請再試一次")
    expect(screen.getByText(removedText)).toBeVisible()
  })

  it("收起過卡片又沒有檔案時，仍然說明移除了舊排程", async () => {
    seed({ hasFile: false, cardHidden: true, tasksRemoved: 3 })
    await renderHome()

    expect(await screen.findByText(removedText)).toBeVisible()
    expect(screen.queryByRole("button", { name: "不需要" })).toBeNull()
  })

  it("別的地方裝的排程在發時，設定只寫一行，沒有按鈕", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows }, { tasks: foreign })
    const manage = await openManage(await renderHome(), /今天的待辦 0\/2/)

    expect(manage.getByText("這台電腦另有 3 個提醒排程在發，launcher 不另外發，避免重複。")).toBeVisible()
    expect(manage.getByRole("group", { name: "提醒" })).toHaveAccessibleDescription(/另有 3 個提醒排程在發/)
    expect(manage.queryByRole("button", { name: /launcher 發送|移除/ })).toBeNull()
  })

  it("提醒關著時，設定說明別處的排程仍會照常發，不當成警告", async () => {
    seed({ hasFile: true, channel: Channel.ChannelOff }, { tasks: foreign })
    const manage = await openManage(await renderHome(), /今天的待辦 0\/2/)

    const note = manage.getByText("這台電腦另有 3 個提醒排程，不受這裡影響，仍會照常發。")
    expect(note).toBeVisible()
    expect(note).not.toHaveClass("text-warning")
    expect(manage.getByRole("group", { name: "提醒" })).toHaveAccessibleDescription(/仍會照常發/)
  })

  it.each([
    [Channel.ChannelOff, false, "關", "不會發任何提醒，近期提醒照樣看得到。"],
    [Channel.ChannelWindows, false, "Windows 通知", "launcher 開著時才發，關掉的期間不會發。"],
    [Channel.ChannelDiscord, true, "Discord", "launcher 開著時才發，關掉的期間不會發。"],
    [Channel.ChannelDiscord, false, "Discord", "貼上 webhook 後才會發送。"],
  ])("發送方式是「%s」、有 webhook 是 %s 時說明會怎麼樣", async (channel, hasWebhook, label, text) => {
    seed({ hasFile: true, channel, hasWebhook })
    const manage = await openManage(await renderHome(), /今天的待辦 0\/2/)

    expect(manage.getByRole("radio", { name: label })).toBeChecked()
    expect(manage.getByRole("group", { name: "提醒" })).toHaveAccessibleDescription(text)
  })

  it("整個畫面找不到 Windows 排程的選項", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    const manage = await openManage(await renderHome(), /今天的待辦 0\/2/)

    expect(manage.queryByText(/安裝到 Windows|Windows 排程/)).toBeNull()
  })
})

describe("設定頁的提醒標題列", () => {
  it("還沒讀到腳本結果時不先說正在發送", () => {
    const state = new State({ hasFile: true, list: ListKind.ListCustom, fileName: "reminders.json", channel: Channel.ChannelWindows })

    expect(remindersValue(state, undefined, false)).toEqual({ text: "讀取中…" })
    expect(remindersValue(state, undefined, true)).toEqual({ text: "讀不到設定", isWarning: true })
  })

  it.each<[string, Partial<State>, Partial<Tasks>, Partial<CheckResult>, boolean]>([
    ["還沒有清單", { hasFile: false, list: ListKind.ListUnset }, {}, {}, false],
    ["還沒有清單", { hasFile: false, list: ListKind.ListNone, channel: Channel.ChannelWindows }, {}, {}, false],
    ["還沒下載到清單", { hasFile: false, list: ListKind.ListDefault }, {}, {}, true],
    ["自訂清單不見了", { hasFile: false }, {}, {}, true],
    ["清單有問題", { channel: Channel.ChannelWindows }, {}, { ok: false }, true],
    ["還沒填 webhook", { channel: Channel.ChannelDiscord }, {}, {}, true],
    ["自訂清單・Discord", { channel: Channel.ChannelDiscord, hasWebhook: true }, {}, {}, false],
    ["預設清單・Windows 通知", { ...preset, channel: Channel.ChannelWindows }, {}, {}, false],
    ["預設清單・不提醒", { ...preset, updatedAt: `${day(-2)} 08:10` }, {}, {}, false],
    ["清單沒更新", { ...preset, updatedAt: `${day(-3)} 08:10` }, {}, {}, true],
    ["自訂清單・不提醒", {}, {}, {}, false],
    ["自訂清單・Windows 通知", { channel: Channel.ChannelWindows }, foreign, {}, false],
  ])("%s", (text, state, tasks, check, isWarning) => {
    const overview = new Overview({ check: goodCheck(check), tasks: new Tasks({ owner: TaskOwner.TasksNone, ...tasks }) })
    const value = remindersValue(new State({ hasFile: true, list: ListKind.ListCustom, fileName: "reminders.json", ...state }), overview, false)

    expect(value).toEqual(isWarning ? { text, isWarning } : { text })
  })
})

describe("發送方式", () => {
  const discord = { hasFile: true, channel: Channel.ChannelDiscord }

  it("關著時首頁照常顯示內容，沒有測試按鈕", async () => {
    seed({ hasFile: true, channel: Channel.ChannelOff })
    const manage = await openManage(await renderHome(), /今天的待辦 0\/2.*目前不會發提醒/s)

    expect(manage.queryByRole("button", { name: /測試/ })).toBeNull()
    expect(reminders.Discord).not.toHaveBeenCalled()
  })

  it("選 Discord 後貼上 webhook 並儲存，才能測試", async () => {
    seed({ hasFile: true, channel: Channel.ChannelOff })
    reminders.SaveDiscord.mockImplementation((async (webhook: string, role: string) => {
      saved = Object.assign(new State(), saved, { hasWebhook: true })
      reminders.Discord.mockResolvedValue(new Discord({ webhook, role }))
      return []
    }) as unknown as typeof RemindersService.SaveDiscord)
    reminders.SendTest.mockResolvedValue(new TestResult({ ok: true, channel: Channel.ChannelDiscord }))
    const { user, ...view } = await renderHome()
    const manage = await openManage({ user, ...view }, /今天的待辦 0\/2/)

    await user.click(manage.getByRole("radio", { name: "Discord" }))
    const field = await manage.findByLabelText("Webhook 網址")
    expect(reminders.SetChannel).toHaveBeenCalledWith(Channel.ChannelDiscord)
    expect(manage.getByRole("button", { name: "發送測試訊息" })).toBeDisabled()
    await user.type(field, WEBHOOK)
    expect(manage.getByText("還沒儲存")).toBeVisible()
    expect(manage.getByText("按儲存後才會發送。")).toBeVisible()
    await user.type(manage.getByLabelText(/身分組 ID/), "123456789012345678")
    await user.click(manage.getByRole("button", { name: "儲存" }))

    expect(await manage.findByText("已儲存")).toBeVisible()
    expect(reminders.SaveDiscord).toHaveBeenCalledWith(WEBHOOK, "123456789012345678")
    expect(manage.getByLabelText("Webhook 網址")).toHaveValue(WEBHOOK)
    await user.click(manage.getByRole("button", { name: "發送測試訊息" }))
    expect(await manage.findByText("已送出。到 Discord 頻道確認有沒有收到。")).toBeVisible()
  })

  it("存好的 webhook 預設遮住，按顯示才看得到", async () => {
    seed({ ...discord, hasWebhook: true })
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    const field = await manage.findByLabelText("Webhook 網址")

    expect(field).toHaveAttribute("type", "password")
    await view.user.click(manage.getByRole("button", { name: "顯示 webhook 網址" }))
    expect(field).toHaveAttribute("type", "text")
    await view.user.click(manage.getByRole("button", { name: "隱藏 webhook 網址" }))
    expect(field).toHaveAttribute("type", "password")
  })

  it("讀不到存好的 Discord 設定時不顯示空白欄位，免得存下去蓋掉", async () => {
    seed({ ...discord, hasWebhook: true })
    reminders.Discord.mockRejectedValue(new Error("reminders: read the Discord settings: busy"))
    const manage = await openManage(await renderHome(), /今天的待辦 0\/2/)

    expect(await manage.findByText(/讀不到存好的 Discord 設定/)).toBeVisible()
    expect(manage.queryByLabelText("Webhook 網址")).toBeNull()
    expect(manage.queryByRole("button", { name: "儲存" })).toBeNull()
  })

  it("讀不到 Discord 設定之後按重試，讀取期間錯誤那一塊留著", async () => {
    seed({ ...discord, hasWebhook: true })
    reminders.Discord.mockRejectedValue(new Error("reminders: read the Discord settings: busy"))
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    await manage.findByText(/讀不到存好的 Discord 設定/)

    reminders.Discord.mockReturnValue(new Promise(() => undefined) as never)
    await view.user.click(manage.getByRole("button", { name: "重試" }))

    expect(await manage.findByRole("button", { name: "重試中…" })).toBeDisabled()
    expect(manage.queryByText("讀取 Discord 設定中…")).toBeNull()
  })

  it("設定頁讀不到提醒設定之後按重試，讀取期間錯誤那一塊留著", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    reminders.Overview.mockRejectedValue(new Error("reminders: script gave no usable result"))
    const view = await renderHome()
    const manage = await openManage(view, "設定")
    await manage.findByText(/讀不到提醒設定：/)

    reminders.Overview.mockReturnValue(new Promise(() => undefined) as never)
    await view.user.click(manage.getByRole("button", { name: "重試" }))

    expect(await manage.findByRole("button", { name: "重試中…" })).toBeDisabled()
    expect(manage.getByText("重新讀取提醒設定中…")).toBeVisible()
  })

  it("網址不合格時列出腳本寫的原因，輸入的內容留著", async () => {
    seed({ ...discord, hasWebhook: true })
    reminders.SaveDiscord.mockResolvedValue(["設定檔：webhook 必須是 Discord Webhook 網址"])
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    const field = await manage.findByLabelText("Webhook 網址")
    await view.user.clear(field)
    await view.user.type(field, "https://example.com")
    await view.user.click(manage.getByRole("button", { name: "儲存" }))

    expect(await manage.findByRole("alert")).toHaveTextContent("設定檔：webhook 必須是 Discord Webhook 網址")
    expect(field).toHaveValue("https://example.com")
    expect(manage.queryByText("已儲存")).toBeNull()
  })

  it("選檔時帶入檔案裡的 webhook 會告知", async () => {
    seed({ hasFile: true, channel: Channel.ChannelOff })
    vi.mocked(Dialogs.OpenFile).mockResolvedValue("C:\\r\\mine.json")
    reminders.Choose.mockResolvedValue(new Chosen({ check: goodCheck(), webhookTaken: true }))
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    await view.user.click(manage.getByRole("button", { name: "重新選擇…" }))

    expect(await manage.findByText("檔案裡的 webhook 已填入 Discord 設定")).toBeVisible()
    expect(reminders.SetChannel).not.toHaveBeenCalled()
  })

  it("Windows 通知測試失敗時寫原因", async () => {
    seed({ hasFile: true, channel: Channel.ChannelWindows })
    reminders.SendTest.mockResolvedValue(new TestResult({ ok: false, channel: Channel.ChannelWindows, reason: "toast_failed" }))
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    await view.user.click(manage.getByRole("button", { name: "跳一則測試通知" }))

    expect(await manage.findByText("沒有送出：Windows 通知跳不出來，檢查 Windows 的通知設定。")).toBeVisible()
  })

  it("沒存成功時回到原本的選項並說明", async () => {
    seed({ hasFile: true, channel: Channel.ChannelOff })
    reminders.SetChannel.mockRejectedValue(new Error("settings: not saved: disk full"))
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    await view.user.click(manage.getByRole("radio", { name: "Windows 通知" }))

    expect(await manage.findByText("設定沒有存成功，請再試一次")).toBeVisible()
    expect(manage.getByRole("radio", { name: "關" })).toBeChecked()
  })
})

describe("還沒儲存的 Discord 設定", () => {
  const ROLE = "123456789012345678"
  const noWebhook = { hasFile: true, channel: Channel.ChannelDiscord }

  async function leaveAndComeBack({ user }: Awaited<ReturnType<typeof renderHome>>) {
    await user.click(screen.getByRole("button", { name: "返回" }))
    await user.click(await homeButton("設定"))
    await screen.findByRole("heading", { name: "設定" })
    return remindersSection()
  }

  async function typeDraft(view: Awaited<ReturnType<typeof renderHome>>) {
    const manage = await openManage(view, "設定")
    await view.user.type(await manage.findByLabelText("Webhook 網址"), WEBHOOK)
    await view.user.type(manage.getByLabelText(/身分組 ID/), ROLE)
    return manage
  }

  function savingWorks() {
    reminders.SaveDiscord.mockImplementation((async (webhook: string, role: string) => {
      change({ hasWebhook: true })
      reminders.Discord.mockResolvedValue(new Discord({ webhook, role }))
      return []
    }) as unknown as typeof RemindersService.SaveDiscord)
  }

  it("按返回再進設定頁，內容還在、照樣遮住，也照樣寫還沒儲存", async () => {
    seed(noWebhook)
    const view = await renderHome()
    await typeDraft(view)

    const manage = await leaveAndComeBack(view)

    const field = await manage.findByLabelText("Webhook 網址")
    expect(field).toHaveValue(WEBHOOK)
    expect(field).toHaveAttribute("type", "password")
    expect(manage.getByLabelText(/身分組 ID/)).toHaveValue(ROLE)
    expect(manage.getByText("還沒儲存")).toBeVisible()
    expect(manage.getByRole("button", { name: "儲存" })).toBeEnabled()
  })

  it("按儲存之前不會交給後端，也不會寫進瀏覽器儲存空間或查詢快取", async () => {
    seed(noWebhook)
    savingWorks()
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    const view = await renderHome()
    await typeDraft(view)
    const manage = await leaveAndComeBack(view)
    await manage.findByLabelText("Webhook 網址")

    const services = [RemindersService, SettingsService, LauncherService, LoginService, AlertSoundService, MapleService]
    const backendCalls = services.flatMap((service) => Object.values(service).flatMap((method) => vi.mocked(method).mock.calls as unknown[][]))
    expect(backendCalls.length).toBeGreaterThan(0)
    expect(JSON.stringify(backendCalls)).not.toMatch(/secret|123456789012345678/)
    expect(setItem).not.toHaveBeenCalled()
    const cached = [...view.queryClient.getQueryCache().getAll(), ...view.queryClient.getMutationCache().getAll()].map(({ state }) => state)
    expect(JSON.stringify(cached)).not.toMatch(/secret|123456789012345678/)

    await view.user.click(manage.getByRole("button", { name: "儲存" }))
    await manage.findByText("已儲存")
    expect(reminders.SaveDiscord.mock.calls).toEqual([[WEBHOOK, ROLE]])
  })

  it("儲存成功後草稿就清掉", async () => {
    seed(noWebhook)
    savingWorks()
    const view = await renderHome()
    const manage = await typeDraft(view)
    await view.user.click(manage.getByRole("button", { name: "儲存" }))
    await manage.findByText("已儲存")

    await waitFor(() => expect(view.store.get(discordDraftAtom)).toEqual({}))
  })

  it("儲存途中離開再回來，成功後草稿一樣清掉", async () => {
    seed(noWebhook)
    let finish!: (problems: string[]) => void
    reminders.SaveDiscord.mockReturnValue(new Promise<string[]>((resolve) => (finish = resolve)) as never)
    const view = await renderHome()
    await view.user.click((await typeDraft(view)).getByRole("button", { name: "儲存" }))
    const manage = await leaveAndComeBack(view)

    change({ hasWebhook: true })
    reminders.Discord.mockResolvedValue(new Discord({ webhook: WEBHOOK, role: ROLE }))
    finish([])

    await waitFor(() => expect(view.store.get(discordDraftAtom)).toEqual({}))
    expect(manage.getByLabelText("Webhook 網址")).toHaveValue(WEBHOOK)
    expect(manage.queryByText("還沒儲存")).toBeNull()
  })

  it("儲存途中又改的內容，成功後還留著", async () => {
    seed(noWebhook)
    let finish!: (problems: string[]) => void
    reminders.SaveDiscord.mockReturnValue(new Promise<string[]>((resolve) => (finish = resolve)) as never)
    const view = await renderHome()
    const manage = await typeDraft(view)
    await view.user.click(manage.getByRole("button", { name: "儲存" }))
    await view.user.type(manage.getByLabelText(/身分組 ID/), "9")

    reminders.Discord.mockResolvedValue(new Discord({ webhook: WEBHOOK, role: ROLE }))
    const reads = reminders.Discord.mock.calls.length
    finish([])
    await waitFor(() => expect(reminders.Discord.mock.calls.length).toBeGreaterThan(reads))

    expect(manage.getByLabelText(/身分組 ID/)).toHaveValue(`${ROLE}9`)
    expect(manage.getByText("還沒儲存")).toBeVisible()
  })

  it("儲存途中把欄位清空，成功後還是空的", async () => {
    seed(noWebhook)
    let finish!: (problems: string[]) => void
    reminders.SaveDiscord.mockReturnValue(new Promise<string[]>((resolve) => (finish = resolve)) as never)
    const view = await renderHome()
    const manage = await typeDraft(view)
    await view.user.click(manage.getByRole("button", { name: "儲存" }))
    await view.user.clear(manage.getByLabelText("Webhook 網址"))

    reminders.Discord.mockResolvedValue(new Discord({ webhook: WEBHOOK, role: ROLE }))
    finish([])

    expect(await manage.findByText("還沒儲存")).toBeVisible()
    await waitFor(() => expect(view.queryClient.isMutating()).toBe(0))
    expect(manage.getByLabelText("Webhook 網址")).toHaveValue("")
  })

  it.each([
    ["有問題", () => reminders.SaveDiscord.mockResolvedValue(["設定檔：webhook 必須是 Discord Webhook 網址"])],
    ["出錯", () => reminders.SaveDiscord.mockRejectedValue(new Error("settings: not saved: disk full"))],
  ])("儲存%s時，離開再回來內容還在", async (_, fail) => {
    seed(noWebhook)
    fail()
    const view = await renderHome()
    await view.user.click((await typeDraft(view)).getByRole("button", { name: "儲存" }))
    await remindersSection().findByRole("alert")

    const manage = await leaveAndComeBack(view)

    expect(await manage.findByLabelText("Webhook 網址")).toHaveValue(WEBHOOK)
    expect(manage.getByText("還沒儲存")).toBeVisible()
  })

  it("自己改回原本的內容，草稿就清掉", async () => {
    seed(noWebhook)
    const view = await renderHome()
    const manage = await typeDraft(view)
    await view.user.clear(manage.getByLabelText("Webhook 網址"))
    await view.user.clear(manage.getByLabelText(/身分組 ID/))

    expect(view.store.get(discordDraftAtom)).toEqual({})
    expect(manage.queryByText("還沒儲存")).toBeNull()
  })
})

describe("可能是 launcher 太舊時，可以開啟開啟下載頁的網頁", () => {
  const REFUSED = "reminders: the scripts refuse the new default list"

  it("首頁沒下載到是因為這一版用不了新清單時，卡片上的重試換成開啟下載頁", async () => {
    seed({ hasFile: false, list: ListKind.ListDefault, updateError: REFUSED })
    const { user } = await renderHome()
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toBe("新的清單這一版 launcher 用不了。")
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull()
    await user.click(screen.getByRole("button", { name: "開啟下載頁" }))

    expect(reminders.OpenReleases).toHaveBeenCalledOnce()
  })

  it("首頁的開啟下載頁打不開時會說明", async () => {
    seed({ hasFile: false, list: ListKind.ListDefault, updateError: REFUSED })
    reminders.OpenReleases.mockRejectedValue(new Error("壞了"))
    const { user } = await renderHome()
    await user.click(await screen.findByRole("button", { name: "開啟下載頁" }))

    expect(await screen.findByText(/網頁沒有打開/)).toBeVisible()
  })

  it("首頁沒下載到是因為連不上時，沒有開啟下載頁", async () => {
    seed({ hasFile: false, list: ListKind.ListDefault, updateError: OFFLINE })
    await renderHome()
    expect(await screen.findByRole("alert")).toHaveTextContent("連不上網路")
    expect(screen.getByRole("button", { name: "重試" })).toBeVisible()
    expect(screen.queryByRole("button", { name: "開啟下載頁" })).toBeNull()
  })

  it("設定裡舊清單還在用、新清單這一版用不了時，重試換成開啟下載頁", async () => {
    seed({ ...preset, updateError: REFUSED })
    const view = await renderHome()
    const manage = await openManage(view, /今天的待辦 0\/2/)
    const alert = manage.getByRole("alert")
    expect(alert).toHaveTextContent("清單是今天 08:10 的，這次沒更新成功：新的清單這一版 launcher 用不了。開啟下載頁")
    expect(within(alert).queryByRole("button", { name: "重試" })).toBeNull()
    await view.user.click(within(alert).getByRole("button", { name: "開啟下載頁" }))

    expect(reminders.OpenReleases).toHaveBeenCalledOnce()
    expect(manage.getByRole("button", { name: "立即更新" })).toBeVisible()
  })

  it("使用中的預設清單沒通過檢查時，先請使用者更新清單，再提 launcher 太舊", async () => {
    seed({ ...preset }, { check: new CheckResult({ ok: false, errors: ["設定檔：extra 不是允許的欄位"] }) })
    reminders.OpenReleases.mockRejectedValue(new Error("壞了"))
    const view = await renderHome()
    const manage = await openManage(view, /活動與提醒/)
    const problems = await manage.findByRole("alert")
    expect(problems).toHaveTextContent("先按「立即更新」。還是不行，可能是這一版 launcher 太舊。開啟下載頁")
    await view.user.click(within(problems).getByRole("button", { name: "開啟下載頁" }))

    expect(await manage.findByText(/網頁沒有打開/)).toBeVisible()
  })

  it.each([
    ["使用中的自訂清單沒通過檢查", { hasFile: true }, { check: new CheckResult({ ok: false, errors: ["壞了"] }) }, /活動與提醒/],
    ["新選的檔案被拒絕", { hasFile: true, refused: ["設定檔：extra 不是允許的欄位"] }, {}, /今天的待辦 0\/2/],
  ])("%s時，網頁修正和開啟下載頁都找得到", async (_, state, overview, opener) => {
    seed(state, overview)
    const view = await renderHome()
    const manage = await openManage(view, opener)
    const problems = await manage.findByRole("alert")
    expect(problems).toHaveTextContent("到網頁修正後重新下載，再選一次。開啟網頁修正")
    expect(problems).toHaveTextContent("如果剛從網頁下載的檔案也不行，可能是這一版 launcher 太舊。開啟下載頁")
    await view.user.click(within(problems).getByRole("button", { name: "開啟下載頁" }))
    await view.user.click(within(problems).getByRole("button", { name: "開啟網頁修正" }))

    expect(reminders.OpenReleases).toHaveBeenCalledOnce()
    expect(reminders.OpenEditor).toHaveBeenCalledOnce()
  })
})
