import { type Page, test as base } from "@playwright/test"
import { join } from "node:path"

import { type Backend, defaults, NOW, serveBackend } from "./fakeBackend"

export { expect } from "@playwright/test"

export const SHOTS = join(import.meta.dirname, "../e2e-results/shots")
const BANNER_HOST = "tw.hicdn.beanfun.com"
const BANNER = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="420"><rect width="1920" height="420" fill="#31478f"/><circle cx="420" cy="190" r="150" fill="#d9c27a"/></svg>`

interface OpenOptions {
  backend?: Backend
  banner?: "loads" | "fails"
  now?: Date
}

class Launcher {
  calls: string[] = []
  readonly problems: string[] = []

  constructor(
    readonly page: Page,
    private readonly theme: string,
  ) {}

  async open({ backend = {}, banner = "loads", now = NOW }: OpenOptions = {}) {
    const { page, problems } = this
    page.on("pageerror", (error) => problems.push(`頁面錯誤：${error.message}`))
    await page.clock.setFixedTime(now)
    await page.addInitScript(() => Object.defineProperty(navigator, "platform", { value: "Win32" }))
    await page.route(
      (url) => url.hostname !== "127.0.0.1" && url.protocol.startsWith("http"),
      (route) => {
        const { hostname } = new URL(route.request().url())
        if (hostname === BANNER_HOST && banner === "loads") return route.fulfill({ contentType: "image/svg+xml", body: BANNER })
        if (hostname !== BANNER_HOST) problems.push(`連到外部網址：${hostname}`)
        return route.abort()
      },
    )
    this.calls = await serveBackend(page, { ...defaults(), ...backend }, problems)
    await page.goto("/")
  }

  async emit(name: string, data: unknown) {
    await this.page.evaluate(
      (event) => {
        const wails: unknown = Reflect.get(window, "_wails")
        if (typeof wails !== "object" || wails === null) throw new Error("Wails runtime is not loaded")
        const dispatch: unknown = Reflect.get(wails, "dispatchWailsEvent")
        if (typeof dispatch !== "function") throw new Error("Wails runtime is not loaded")
        dispatch(event)
      },
      { name, data },
    )
  }

  async openSettings(section?: string) {
    await this.page.getByRole("button", { name: /^設定/ }).click()
    if (section) await this.page.locator("summary", { hasText: section }).click()
  }

  async shot(name: string) {
    await this.page.evaluate(() => document.fonts.ready)
    await this.page.screenshot({ path: join(SHOTS, this.theme, `${name}.png`), animations: "disabled" })
  }
}

export const test = base.extend<{ launcher: Launcher }>({
  launcher: async ({ page }, use, testInfo) => {
    const launcher = new Launcher(page, testInfo.project.name)
    await use(launcher)
    base.expect(launcher.problems).toEqual([])
  },
})
