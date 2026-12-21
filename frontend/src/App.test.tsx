import { screen } from "@testing-library/react"
import { CancellablePromise } from "@wailsio/runtime"
import { describe, expect, it, vi } from "vitest"

import { Account, LoginInfo, LoginService } from "@bindings/beanfun"
import App from "@/App"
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
