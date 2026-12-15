import { screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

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
