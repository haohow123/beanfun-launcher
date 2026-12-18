import { screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Option, Service as AlertSoundService, Sound } from "@bindings/alertsound"
import { LauncherService } from "@bindings/launcher"
import { Service as SettingsService } from "@bindings/settings"
import { SettingsPage } from "@/pages/SettingsPage"
import { renderWithProviders } from "@/test/render"

const meta = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!

describe("外觀", () => {
  beforeEach(() => {
    document.head.insertAdjacentHTML("beforeend", '<meta name="color-scheme" content="light dark" />')
    vi.mocked(SettingsService.Appearance).mockResolvedValue("")
  })
  afterEach(() => meta().remove())

  it("預設選系統", async () => {
    renderWithProviders(<SettingsPage />)
    await waitFor(() => expect(screen.getByRole("radio", { name: "系統" })).toBeChecked())
  })

  it("選深色會馬上套用並存檔", async () => {
    const { user } = renderWithProviders(<SettingsPage />)
    await waitFor(() => expect(screen.getByRole("radio", { name: "系統" })).toBeChecked())
    await user.click(screen.getByRole("radio", { name: "深色" }))
    expect(meta().content).toBe("dark")
    expect(SettingsService.SetAppearance).toHaveBeenCalledWith("dark")
    expect(screen.getByRole("radio", { name: "深色" })).toBeChecked()
  })

  it("存檔失敗就換回原本的外觀並顯示錯誤", async () => {
    vi.mocked(SettingsService.SetAppearance).mockRejectedValueOnce(new Error("disk full"))
    const { user } = renderWithProviders(<SettingsPage />)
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
    renderWithProviders(<SettingsPage />)
    const input = await screen.findByLabelText("遊戲位置")
    expect(input).toHaveAttribute("spellcheck", "false")
  })

  it("按 Enter 會存檔，接著離開輸入框不會再存一次", async () => {
    const pending = deferred()
    vi.mocked(LauncherService.SetGamePath).mockReturnValue(pending.promise as never)
    const { user } = renderWithProviders(<SettingsPage />)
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
    const { user } = renderWithProviders(<SettingsPage />)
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

  it("離開輸入框一樣會存檔", async () => {
    const { user } = renderWithProviders(<SettingsPage />)
    const input = await screen.findByLabelText("遊戲位置")

    await user.type(input, "D:\\Games\\MapleStory.exe")
    await user.click(document.body)

    await waitFor(() => expect(LauncherService.SetGamePath).toHaveBeenCalledWith("D:\\Games\\MapleStory.exe"))
    expect(LauncherService.SetGamePath).toHaveBeenCalledTimes(1)
  })

  it("內容沒變時按 Enter 不會存檔", async () => {
    const { user } = renderWithProviders(<SettingsPage />)
    const input = await screen.findByLabelText("遊戲位置")

    await user.type(input, "{Enter}")

    expect(LauncherService.SetGamePath).not.toHaveBeenCalled()
  })

  it("提示音清單是有名稱的 fieldset", async () => {
    vi.mocked(AlertSoundService.Options).mockResolvedValue([new Option({ sound: new Sound({ kind: "none" }), label: "不播放", group: "none" })])
    renderWithProviders(<SettingsPage />)

    expect(await screen.findByRole("group", { name: "伺服器開機提示音" })).toBeVisible()
  })
})
