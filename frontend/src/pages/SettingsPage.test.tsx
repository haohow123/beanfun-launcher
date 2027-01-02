import { act, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Option, Selection, Service as AlertSoundService, Sound } from "@bindings/alertsound"
import { GameCheck, GamePathInfo, LauncherService } from "@bindings/launcher"
import { Service as RemindersService } from "@bindings/reminders"
import { Service as SettingsService } from "@bindings/settings"
import { SettingsPage } from "@/pages/SettingsPage"
import { alertSoundOptionsQueryKey, alertSoundSelectedQueryKey } from "@/queries/alertSound"
import { gamePathQueryKey } from "@/queries/gamePath"
import { openSectionsAtom } from "@/state/settings"
import { renderWithProviders } from "@/test/render"

function renderSettings() {
  const view = renderWithProviders(<SettingsPage />)
  act(() => view.store.set(openSectionsAtom, { reminders: true, "alert-sound": true }))
  return view
}

const meta = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!

describe("外觀", () => {
  beforeEach(() => {
    document.head.insertAdjacentHTML("beforeend", '<meta name="color-scheme" content="light dark" />')
    vi.mocked(SettingsService.Appearance).mockResolvedValue("")
  })
  afterEach(() => meta().remove())

  it("預設選系統", async () => {
    renderSettings()
    await waitFor(() => expect(screen.getByRole("radio", { name: "系統" })).toBeChecked())
  })

  it("選深色會馬上套用並存檔", async () => {
    const { user } = renderSettings()
    await waitFor(() => expect(screen.getByRole("radio", { name: "系統" })).toBeChecked())
    await user.click(screen.getByRole("radio", { name: "深色" }))
    expect(meta().content).toBe("dark")
    expect(SettingsService.SetAppearance).toHaveBeenCalledWith("dark")
    expect(screen.getByRole("radio", { name: "深色" })).toBeChecked()
  })

  it("存檔失敗就換回原本的外觀並顯示錯誤", async () => {
    vi.mocked(SettingsService.SetAppearance).mockRejectedValueOnce(new Error("disk full"))
    const { user } = renderSettings()
    await waitFor(() => expect(screen.getByRole("radio", { name: "系統" })).toBeChecked())
    await user.click(screen.getByRole("radio", { name: "淺色" }))
    await waitFor(() => expect(meta().content).toBe("light dark"))
    expect(screen.getByRole("radio", { name: "系統" })).toBeChecked()
    expect(screen.getByText(/disk full|失敗|錯誤/)).toBeInTheDocument()
  })
})

describe("遊戲位置", () => {
  function deferred() {
    let resolve!: () => void
    const promise = new Promise<void>((r) => (resolve = r))
    return { promise, resolve }
  }

  it("輸入框有「遊戲位置」的標籤，而且不檢查拼字", async () => {
    renderSettings()
    const input = await screen.findByLabelText("遊戲位置")
    expect(input).toHaveAttribute("spellcheck", "false")
  })

  it("按 Enter 會存檔，接著離開輸入框不會再存一次", async () => {
    const pending = deferred()
    vi.mocked(LauncherService.SetGamePath).mockReturnValue(pending.promise as never)
    const { user } = renderSettings()
    const input = await screen.findByLabelText("遊戲位置")

    await user.type(input, "D:\\Games\\MapleStory.exe{Enter}")
    await waitFor(() => expect(LauncherService.SetGamePath).toHaveBeenCalledWith("D:\\Games\\MapleStory.exe"))
    await user.click(document.body)
    pending.resolve()

    await waitFor(() => expect(screen.getByRole("button", { name: "測試" })).toBeEnabled())
    expect(LauncherService.SetGamePath).toHaveBeenCalledTimes(1)
  })

  it("按 Enter 存檔還沒完成時改了內容再離開，會存改過的內容而且不會被換回去", async () => {
    const first = deferred()
    const second = deferred()
    vi.mocked(LauncherService.SetGamePath)
      .mockReturnValueOnce(first.promise as never)
      .mockReturnValueOnce(second.promise as never)
    const { user } = renderSettings()
    const input = await screen.findByLabelText("遊戲位置")

    await user.type(input, "D:\\A.exe{Enter}")
    await waitFor(() => expect(LauncherService.SetGamePath).toHaveBeenCalledWith("D:\\A.exe"))
    await user.clear(input)
    await user.type(input, "D:\\B.exe")
    await user.click(document.body)
    await waitFor(() => expect(LauncherService.SetGamePath).toHaveBeenCalledWith("D:\\B.exe"))
    first.resolve()
    await first.promise

    expect(LauncherService.SetGamePath).toHaveBeenCalledTimes(2)
    expect(input).toHaveValue("D:\\B.exe")
    second.resolve()
  })

  it("按 Enter 存檔還沒完成時繼續打字，存完後剛打的字還在", async () => {
    const pending = deferred()
    vi.mocked(LauncherService.SetGamePath).mockReturnValueOnce(pending.promise as never)
    const { user } = renderSettings()
    const input = await screen.findByLabelText("遊戲位置")

    await user.type(input, "D:\\A{Enter}")
    await waitFor(() => expect(LauncherService.SetGamePath).toHaveBeenCalledWith("D:\\A"))
    vi.mocked(LauncherService.GamePath).mockResolvedValue(new GamePathInfo({ setting: "D:\\A" }))
    await user.type(input, "BC")
    pending.resolve()

    await waitFor(() => expect(screen.getByRole("button", { name: "測試" })).toBeEnabled())
    expect(input).toHaveValue("D:\\ABC")
  })

  it("離開輸入框一樣會存檔", async () => {
    const { user } = renderSettings()
    const input = await screen.findByLabelText("遊戲位置")

    await user.type(input, "D:\\Games\\MapleStory.exe")
    await user.click(document.body)

    await waitFor(() => expect(LauncherService.SetGamePath).toHaveBeenCalledWith("D:\\Games\\MapleStory.exe"))
    expect(LauncherService.SetGamePath).toHaveBeenCalledTimes(1)
  })

  it("內容沒變時按 Enter 不會存檔", async () => {
    const { user } = renderSettings()
    const input = await screen.findByLabelText("遊戲位置")

    await user.type(input, "{Enter}")

    expect(LauncherService.SetGamePath).not.toHaveBeenCalled()
  })

  it("提示音清單是有名稱的 fieldset", async () => {
    vi.mocked(AlertSoundService.Options).mockResolvedValue([new Option({ sound: new Sound({ kind: "none" }), label: "不播放", group: "none" })])
    renderSettings()

    expect(await screen.findByRole("group", { name: "伺服器開機提示音" })).toBeVisible()
  })
})

describe("遊戲位置讀取失敗", () => {
  it("第一次就讀不到時顯示錯誤和重試，輸入框不顯示找不到遊戲", async () => {
    vi.mocked(LauncherService.GamePath).mockRejectedValue(new Error("boom"))
    const { user } = renderSettings()

    expect(await screen.findByText(/讀不到遊戲位置/)).toHaveAttribute("role", "alert")
    expect(screen.getByLabelText("遊戲位置")).toHaveAttribute("placeholder", "")

    vi.mocked(LauncherService.GamePath).mockResolvedValue(new GamePathInfo({ setting: "D:\\Maple\\MapleStory.exe", check: new GameCheck({ ok: true }) }))
    await user.click(within(screen.getByText(/讀不到遊戲位置/).parentElement!).getByRole("button", { name: "重試" }))

    await waitFor(() => expect(screen.getByLabelText("遊戲位置")).toHaveValue("D:\\Maple\\MapleStory.exe"))
    expect(screen.queryByText(/讀不到遊戲位置/)).toBeNull()
  })

  it("設定檔讀不到時按測試，會說讀不到設定檔", async () => {
    vi.mocked(LauncherService.TestGamePath).mockRejectedValueOnce(new Error("launcher: saved game path unknown: settings: file unreadable: read failed"))
    const { user } = renderSettings()

    await user.click(await screen.findByRole("button", { name: "測試" }))

    expect(await screen.findByText(/設定檔目前讀不到/)).toBeVisible()
  })

  it("還在讀取時輸入框不顯示找不到遊戲", async () => {
    vi.mocked(LauncherService.GamePath).mockReturnValue(new Promise(() => undefined) as never)
    renderSettings()

    expect(await screen.findByLabelText("遊戲位置")).toHaveAttribute("placeholder", "")
  })

  it("已有資料時重新讀取失敗，保留原本的路徑並提示可以重試", async () => {
    vi.mocked(LauncherService.GamePath).mockResolvedValue(new GamePathInfo({ setting: "D:\\Maple\\MapleStory.exe", check: new GameCheck({ ok: true }) }))
    const { queryClient } = renderSettings()
    await waitFor(() => expect(screen.getByLabelText("遊戲位置")).toHaveValue("D:\\Maple\\MapleStory.exe"))

    vi.mocked(LauncherService.GamePath).mockRejectedValue(new Error("boom"))
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: gamePathQueryKey })
    })

    expect(await screen.findByText(/遊戲位置讀取失敗/)).toBeVisible()
    expect(screen.getByLabelText("遊戲位置")).toHaveValue("D:\\Maple\\MapleStory.exe")
  })
})

describe("提示音讀取失敗", () => {
  const silent = new Option({ sound: new Sound({ kind: "none" }), label: "不播放", group: "none" })

  it("清單第一次就讀不到時顯示錯誤和重試", async () => {
    vi.mocked(AlertSoundService.Options).mockRejectedValue(new Error("boom"))
    const { user } = renderSettings()

    const alert = await screen.findByText(/讀不到提示音：/)
    expect(alert).toHaveAttribute("role", "alert")

    vi.mocked(AlertSoundService.Options).mockResolvedValue([silent])
    await user.click(within(alert.parentElement!).getByRole("button", { name: "重試" }))

    expect(await screen.findByRole("radio", { name: "不播放" })).toBeVisible()
  })

  it("讀不到目前選的提示音時在清單上方說明，按重試會選回來", async () => {
    vi.mocked(AlertSoundService.Options).mockResolvedValue([silent])
    vi.mocked(AlertSoundService.Selected).mockRejectedValue(new Error("boom"))
    const { user } = renderSettings()

    const message = await screen.findByText(/讀不到目前選的提示音：/)
    expect(message).toHaveAttribute("role", "alert")
    expect(await screen.findByRole("radio", { name: "不播放" })).not.toBeChecked()

    vi.mocked(AlertSoundService.Selected).mockResolvedValue(new Selection({ sound: new Sound({ kind: "none" }) }))
    await user.click(within(message.parentElement!).getByRole("button", { name: "重試" }))

    await waitFor(() => expect(screen.getByRole("radio", { name: "不播放" })).toBeChecked())
    expect(screen.queryByText(/讀不到目前選的提示音/)).toBeNull()
  })

  it("清單和目前選的都讀不到時只顯示一則錯誤", async () => {
    vi.mocked(AlertSoundService.Options).mockRejectedValue(new Error("boom"))
    vi.mocked(AlertSoundService.Selected).mockRejectedValue(new Error("boom"))
    renderSettings()

    expect(await screen.findByText(/讀不到提示音：/)).toBeVisible()
    expect(screen.queryByText(/讀不到目前選的提示音/)).toBeNull()
  })

  it("已有清單時重新讀取失敗，清單留著，重試會兩個都重讀", async () => {
    vi.mocked(AlertSoundService.Options).mockResolvedValue([silent])
    vi.mocked(AlertSoundService.Selected).mockResolvedValue(new Selection({ sound: new Sound({ kind: "none" }) }))
    const { user, queryClient } = renderSettings()
    await waitFor(() => expect(screen.getByRole("radio", { name: "不播放" })).toBeChecked())

    vi.mocked(AlertSoundService.Options).mockRejectedValue(new Error("boom"))
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: alertSoundOptionsQueryKey })
    })

    const hint = await screen.findByText(/提示音讀取失敗/)
    expect(screen.getByRole("radio", { name: "不播放" })).toBeChecked()

    const before = {
      options: vi.mocked(AlertSoundService.Options).mock.calls.length,
      selected: vi.mocked(AlertSoundService.Selected).mock.calls.length,
    }
    vi.mocked(AlertSoundService.Options).mockResolvedValue([silent])
    await user.click(within(hint.closest("output")!).getByRole("button", { name: "重試" }))

    await waitFor(() => expect(screen.queryByText(/提示音讀取失敗/)).toBeNull())
    expect(AlertSoundService.Options).toHaveBeenCalledTimes(before.options + 1)
    expect(AlertSoundService.Selected).toHaveBeenCalledTimes(before.selected + 1)
  })

  it("只有目前選的提示音重新讀取失敗時也會提示", async () => {
    vi.mocked(AlertSoundService.Options).mockResolvedValue([silent])
    vi.mocked(AlertSoundService.Selected).mockResolvedValue(new Selection({ sound: new Sound({ kind: "none" }) }))
    const { queryClient } = renderSettings()
    await waitFor(() => expect(screen.getByRole("radio", { name: "不播放" })).toBeChecked())

    vi.mocked(AlertSoundService.Selected).mockRejectedValue(new Error("boom"))
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: alertSoundSelectedQueryKey })
    })

    expect(await screen.findByText(/提示音讀取失敗/)).toBeVisible()
    expect(screen.getByRole("radio", { name: "不播放" })).toBeChecked()
  })
})

describe("收合的區塊", () => {
  function headerOf(title: string) {
    return within(screen.getByRole("heading", { name: title }).closest("summary")!)
  }

  it("外觀和遊戲位置固定顯示，提醒和提示音預設收合", async () => {
    vi.mocked(AlertSoundService.Options).mockResolvedValue([new Option({ sound: new Sound({ kind: "none" }), label: "無聲", group: "none" })])
    vi.mocked(AlertSoundService.Selected).mockResolvedValue(new Selection({ sound: new Sound({ kind: "none" }) }))
    renderWithProviders(<SettingsPage />)

    expect(await headerOf("伺服器開機提示音").findByText("無聲")).toBeVisible()
    expect(screen.getByRole("radio", { name: "深色" })).toBeVisible()
    expect(screen.getByLabelText("遊戲位置")).toBeVisible()
    expect(screen.getByRole("heading", { name: "外觀" }).closest("details")).toBeNull()
    expect(screen.getByRole("heading", { name: "遊戲位置" }).closest("details")).toBeNull()
    expect(screen.getByText("伺服器從關閉變成開啟時播放")).not.toBeVisible()
  })

  it("音檔不見時標題列改寫警告", async () => {
    vi.mocked(AlertSoundService.Options).mockResolvedValue([])
    vi.mocked(AlertSoundService.Selected).mockResolvedValue(new Selection({ sound: new Sound({ kind: "custom", path: "D:\\a.wav" }), missing: true }))
    renderWithProviders(<SettingsPage />)

    expect(await headerOf("伺服器開機提示音").findByText("找不到音檔")).toBeVisible()
  })

  it("點標題展開，再點一次收合", async () => {
    const { user } = renderWithProviders(<SettingsPage />)
    const title = screen.getByRole("heading", { name: "伺服器開機提示音" })

    await user.click(title)
    expect(await screen.findByText("伺服器從關閉變成開啟時播放")).toBeVisible()
    await user.click(title)
    await waitFor(() => expect(screen.getByText("伺服器從關閉變成開啟時播放")).not.toBeVisible())
  })

  it("返回時路徑存不起來，會留在設定頁並回到輸入框", async () => {
    vi.mocked(LauncherService.SetGamePath).mockRejectedValue(new Error("disk full"))
    const { user } = renderSettings()
    const input = await screen.findByLabelText("遊戲位置")
    await user.type(input, "D:\\A.exe")
    await user.click(screen.getByRole("button", { name: "返回" }))

    await waitFor(() => expect(input).toHaveFocus())
  })
})

describe("launcher 版本", () => {
  it("寫出這一版的版本，按鈕開啟下載頁", async () => {
    vi.mocked(SettingsService.Version).mockResolvedValue("v0.7.1")
    const { user } = renderSettings()
    expect(await screen.findByText("v0.7.1")).toBeVisible()
    await user.click(screen.getByRole("button", { name: "開啟下載頁" }))

    expect(RemindersService.OpenReleases).toHaveBeenCalledOnce()
  })

  it("下載頁打不開時會說明", async () => {
    vi.mocked(RemindersService.OpenReleases).mockRejectedValue(new Error("壞了"))
    const { user } = renderSettings()
    await user.click(screen.getByRole("button", { name: "開啟下載頁" }))

    expect(await screen.findByText(/網頁沒有打開/)).toBeVisible()
  })

  it("不寫有沒有新版", async () => {
    vi.mocked(SettingsService.Version).mockResolvedValue("v0.7.1")
    renderSettings()
    const row = (await screen.findByText("v0.7.1")).closest("section")!
    expect(row).not.toHaveTextContent(/新版|最新|更新/)
  })
})
