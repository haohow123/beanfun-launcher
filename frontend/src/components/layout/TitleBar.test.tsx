import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { Window } from "@wailsio/runtime"
import { describe, expect, it, vi } from "vitest"

import { TitleBar } from "@/components/layout/TitleBar"
import { stubPlatform } from "@/test/platform"

describe("標題列", () => {
  it("Windows 上有標題，以及「視窗控制」群組裡的最小化與關閉視窗", () => {
    stubPlatform("Win32")
    render(<TitleBar />)

    expect(screen.getByText("Beanfun Launcher")).toBeInTheDocument()
    const controls = within(screen.getByRole("group", { name: "視窗控制" })).getAllByRole("button")
    expect(controls.map((button) => button.getAttribute("aria-label"))).toEqual(["最小化", "關閉視窗"])
    expect(controls.map((button) => button.getAttribute("type"))).toEqual(["button", "button"])
  })

  it("Windows 上標題左邊有 app 圖示，按住圖示拖曳的是視窗而不是圖片", () => {
    stubPlatform("Win32")
    const { container } = render(<TitleBar />)

    const icon = container.querySelector("img")
    expect(icon?.nextElementSibling).toBe(screen.getByText("Beanfun Launcher"))
    expect(icon).toHaveAttribute("draggable", "false")
    expect(icon).toHaveAttribute("alt", "")
  })

  it("Windows 上按最小化只會最小化視窗", async () => {
    stubPlatform("Win32")
    const minimise = vi.spyOn(Window, "Minimise").mockResolvedValue()
    const close = vi.spyOn(Window, "Close").mockResolvedValue()
    render(<TitleBar />)

    await userEvent.click(screen.getByRole("button", { name: "最小化" }))

    expect(minimise).toHaveBeenCalledTimes(1)
    expect(close).not.toHaveBeenCalled()
  })

  it("Windows 上按關閉視窗只會關閉視窗", async () => {
    stubPlatform("Win32")
    const minimise = vi.spyOn(Window, "Minimise").mockResolvedValue()
    const close = vi.spyOn(Window, "Close").mockResolvedValue()
    render(<TitleBar />)

    await userEvent.click(screen.getByRole("button", { name: "關閉視窗" }))

    expect(close).toHaveBeenCalledTimes(1)
    expect(minimise).not.toHaveBeenCalled()
  })

  it("Windows 上沒有最大化", () => {
    stubPlatform("Win32")
    render(<TitleBar />)

    expect(screen.getAllByRole("button")).toHaveLength(2)
    expect(screen.queryByRole("button", { name: /最大化|還原/ })).toBeNull()
  })

  it("Windows 上關閉視窗在紅底時，焦點框換成紅底上的文字色", () => {
    stubPlatform("Win32")
    render(<TitleBar />)

    const close = screen.getByRole("button", { name: "關閉視窗" })
    expect(close).toHaveClass("outline-highlight", "hover:bg-danger-solid", "hover:outline-on-danger-solid")
    expect(screen.getByRole("button", { name: "最小化" })).not.toHaveClass("hover:outline-on-danger-solid")
  })

  it("macOS 上有標題和拖曳區，沒有視窗按鈕", () => {
    stubPlatform("MacIntel")
    const { container } = render(<TitleBar />)

    expect(screen.getByText("Beanfun Launcher")).toBeInTheDocument()
    expect(container.querySelector(".app-titlebar")).not.toBeNull()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("其他平台不渲染", () => {
    stubPlatform("Linux x86_64")
    const { container } = render(<TitleBar />)

    expect(container).toBeEmptyDOMElement()
  })
})
