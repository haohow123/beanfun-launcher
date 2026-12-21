import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { FullPageDialog } from "@/components/FullPageDialog"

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

  it("關閉鈕是 method=dialog 表單的送出鈕，交給瀏覽器關閉", () => {
    const dialog = renderDialog()

    const close = within(dialog).getByRole("button", { name: "關閉", hidden: true })
    expect(close).toHaveAttribute("type", "submit")
    expect(close.closest("form")).toHaveAttribute("method", "dialog")
  })
})
