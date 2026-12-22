import { screen } from "@testing-library/react"
import { CancellablePromise } from "@wailsio/runtime"
import { describe, expect, it, vi } from "vitest"

import { Account, LoginInfo, LoginService } from "@bindings/beanfun"
import App from "@/App"
import { stubPlatform } from "@/test/platform"
import { renderWithProviders } from "@/test/render"

async function renderHome() {
  vi.mocked(LoginService.ListLogins).mockResolvedValue([new LoginInfo({ id: "a", label: "帳號甲", name: "" })])
  vi.mocked(LoginService.GetAccounts).mockImplementation(() => CancellablePromise.resolve([new Account({ sid: "sid-a", ssn: "ssn-a", sname: "楓之谷甲" })]))
  const view = renderWithProviders(<App />)
  await screen.findByText("sid-a")
  return view
}

function pageOf(el: HTMLElement) {
  return el.closest(".page")
}

describe("進出設定頁", () => {
  it("還沒開過設定頁時，畫面上只有首頁", async () => {
    await renderHome()

    expect(document.querySelectorAll(".page-stack > .page")).toHaveLength(1)
    expect(screen.queryByRole("heading", { name: "設定" })).toBeNull()
  })

  it("開設定頁時首頁留在 DOM，藏起來並設為 inert，焦點移到返回鈕", async () => {
    const { user } = await renderHome()
    const home = pageOf(screen.getByText("sid-a"))

    await user.click(screen.getByRole("button", { name: "設定" }))

    const settings = pageOf(await screen.findByRole("heading", { name: "設定" }))
    expect(settings).not.toHaveAttribute("hidden")
    expect(settings).not.toHaveAttribute("inert")
    expect(home).toContainElement(screen.getByText("sid-a"))
    expect(home).toHaveAttribute("hidden")
    expect(home).toHaveAttribute("inert")
    expect(screen.getByRole("button", { name: "← 返回" })).toHaveFocus()
  })

  it("返回後首頁恢復，設定頁藏起來並設為 inert，焦點回到設定鈕", async () => {
    const { user } = await renderHome()
    const home = pageOf(screen.getByText("sid-a"))
    await user.click(screen.getByRole("button", { name: "設定" }))
    const settings = pageOf(await screen.findByRole("heading", { name: "設定" }))

    await user.click(screen.getByRole("button", { name: "← 返回" }))

    expect(home).not.toHaveAttribute("hidden")
    expect(home).not.toHaveAttribute("inert")
    expect(settings).toHaveAttribute("hidden")
    expect(settings).toHaveAttribute("inert")
    expect(screen.getByRole("button", { name: "設定" })).toHaveFocus()
    expect(vi.mocked(LoginService.GetAccounts)).toHaveBeenCalledTimes(1)
  })

  it("每次開設定頁都是新的一頁", async () => {
    const { user } = await renderHome()
    await user.click(screen.getByRole("button", { name: "設定" }))
    const first = await screen.findByRole("heading", { name: "設定" })
    await user.click(screen.getByRole("button", { name: "← 返回" }))

    await user.click(screen.getByRole("button", { name: "設定" }))

    const second = await screen.findByRole("heading", { name: "設定" })
    expect(second).not.toBe(first)
    expect(document.querySelectorAll(".page-stack > .page")).toHaveLength(2)
    expect(screen.getByRole("button", { name: "← 返回" })).toHaveFocus()
  })
})

describe("標題列與頁面的關係", () => {
  function titleBars() {
    return [...document.querySelectorAll<HTMLElement>(".app-titlebar:not(dialog *)")]
  }

  it("只有一條，不在任何頁面裡", async () => {
    stubPlatform("Win32")
    await renderHome()

    expect(titleBars()).toHaveLength(1)
    expect(titleBars()[0]?.closest(".page, .page-stack")).toBeNull()
  })

  it("設定頁開著時仍然只有一條，祖先沒有 inert 或 hidden", async () => {
    stubPlatform("Win32")
    const { user } = await renderHome()

    await user.click(screen.getByRole("button", { name: "設定" }))
    await screen.findByRole("heading", { name: "設定" })

    expect(titleBars()).toHaveLength(1)
    expect(titleBars()[0]?.closest("[inert], [hidden]")).toBeNull()
    expect(screen.getByRole("button", { name: "關閉視窗" })).toBeInTheDocument()
  })

  it("頁面在標題列之外自己的捲動容器裡，容器是絕對定位子元素的定位基準", async () => {
    stubPlatform("Win32")
    await renderHome()

    const scroller = document.querySelector(".page-stack")?.parentElement
    expect(scroller).toHaveClass("relative", "min-h-0", "flex-1", "overflow-y-auto")
    expect(scroller).not.toContainElement(titleBars()[0] ?? null)
    expect(scroller?.parentElement).toHaveClass("h-dvh")
  })

  it("Tab 順序上視窗按鈕排在頁面的控制項之後", async () => {
    stubPlatform("Win32")
    await renderHome()

    const buttons = screen.getAllByRole("button")
    expect(buttons.slice(-2).map((button) => button.getAttribute("aria-label"))).toEqual(["最小化", "關閉視窗"])
    expect(buttons.length).toBeGreaterThan(2)
  })
})

describe("還沒點過畫面時用鍵盤捲動", () => {
  function scroller() {
    return document.querySelector<HTMLElement>(".page-stack")?.parentElement
  }

  it.each(["{PageDown}", "{PageUp}", " ", "{ArrowDown}", "{ArrowUp}", "{Home}", "{End}"])("焦點在文件本身時按 %s，焦點移到捲動容器", async (key) => {
    stubPlatform("Win32")
    const { user } = await renderHome()
    expect(document.body).toHaveFocus()

    await user.keyboard(key)

    expect(scroller()).toHaveFocus()
  })

  it.each(["{Tab}", "{Shift>}{Tab}{/Shift}", "{Enter}", "a"])("焦點在文件本身時按 %s，捲動容器不會拿到焦點", async (key) => {
    stubPlatform("Win32")
    const { user } = await renderHome()

    await user.keyboard(key)

    expect(scroller()).not.toHaveFocus()
  })

  it("焦點在某個控制項上時按 PageDown，焦點留在原地", async () => {
    stubPlatform("Win32")
    const { user } = await renderHome()
    const settings = screen.getByRole("button", { name: "設定" })
    settings.focus()

    await user.keyboard("{PageDown}")

    expect(settings).toHaveFocus()
  })

  it("捲動容器可以用程式聚焦，但不在 Tab 順序裡，也不畫焦點框", async () => {
    stubPlatform("Win32")
    await renderHome()

    expect(scroller()).toHaveAttribute("tabindex", "-1")
    expect(scroller()).toHaveClass("outline-hidden")
  })
})
