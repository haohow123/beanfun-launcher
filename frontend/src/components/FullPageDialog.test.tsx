import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { FullPageDialog } from "@/components/FullPageDialog"
import { stubPlatform } from "@/test/platform"

function renderDialog() {
  render(
    <FullPageDialog title="接下來 7 天">
      <p>內容</p>
    </FullPageDialog>,
  )
  return screen.getByRole("dialog", { hidden: true })
}

describe("整頁跳窗", () => {
  it("沒開啟時內容看不到，也不在無障礙樹裡", () => {
    renderDialog()

    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.getByText("內容")).not.toBeVisible()
  })

  it("是原生 dialog，以標題命名，不自己加 role 或 aria-modal", () => {
    const dialog = renderDialog()

    expect(dialog.tagName).toBe("DIALOG")
    const heading = within(dialog).getByRole("heading", { level: 1, hidden: true })
    expect(heading).toHaveTextContent("接下來 7 天")
    expect(dialog).toHaveAttribute("aria-labelledby", heading.id)
    expect(dialog).not.toHaveAttribute("role")
    expect(dialog).not.toHaveAttribute("aria-modal")
    expect(dialog).not.toHaveAttribute("open")
  })

  it("返回鈕是 method=dialog 表單的送出鈕，交給瀏覽器關閉", () => {
    const dialog = renderDialog()

    const back = within(dialog).getByRole("button", { name: "返回", hidden: true })
    expect(back).toHaveAttribute("type", "submit")
    expect(back.closest("form")).toHaveAttribute("method", "dialog")
  })

  it("Windows 上跳窗裡有自己的標題列", () => {
    stubPlatform("Win32")
    const dialog = renderDialog()

    expect(dialog.querySelectorAll(".app-titlebar")).toHaveLength(1)
    expect(within(dialog).getByRole("button", { name: "關閉視窗", hidden: true })).toBeInTheDocument()
  })

  it("Windows 上跳窗裡第一個可聚焦的元素是返回鈕，不是視窗按鈕，而且開啟時由它取得焦點", () => {
    stubPlatform("Win32")
    const dialog = renderDialog()

    const buttons = within(dialog).getAllByRole("button", { hidden: true })
    expect(buttons.map((el) => el.getAttribute("aria-label") ?? el.textContent)).toEqual(["返回", "最小化", "關閉視窗"])
    expect(buttons[0]).toHaveAttribute("autofocus")
  })

  it("標題列和內容在同一個捲動容器裡，焦點在返回鈕時也能用鍵盤捲動", () => {
    const dialog = renderDialog()

    const scroller = within(dialog).getByText("內容").parentElement
    expect(scroller).toHaveClass("overflow-y-auto")
    expect(scroller).toHaveAttribute("tabindex", "-1")
    expect(scroller).toContainElement(within(dialog).getByRole("button", { name: "返回", hidden: true }))
  })
})
