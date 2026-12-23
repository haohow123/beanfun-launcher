import { type Browser, chromium, expect, type Page, test as base } from "@playwright/test"
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

export { expect } from "@playwright/test"

const EXE = join(import.meta.dirname, "../../bin/launcher-apptest.exe")
const CLASSES = String.raw`HKCU\Software\Classes`
const TOAST_KEY = String.raw`${CLASSES}\AppUserModelId\beanfun-launcher-apptest`
const SERVER = "http://127.0.0.1:9250"
const SHOTS = join(import.meta.dirname, "../e2e-results/app")

const APP_ID = "beanfun-launcher-apptest"
const SCRIPT_ARGS = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]

async function runScript(name: string, args: string[]) {
  const script = spawn("powershell.exe", [...SCRIPT_ARGS, join(import.meta.dirname, name), ...args], { stdio: ["ignore", "pipe", "inherit"] })
  let output = ""
  script.stdout.setEncoding("utf8").on("data", (text: string) => (output += text))
  await expect.poll(() => output).toContain("ready")
  return () => output
}

export interface WindowColor {
  ms: number
  rgb: string
}

class App {
  clipboard = ""
  readonly dir = mkdtempSync(join(tmpdir(), "beanfun-apptest-"))
  readonly settingsPath = join(this.dir, "Roaming/beanfun-launcher/settings.json")
  readonly gamePath = join(this.dir, "MapleStory.exe")
  private process?: ChildProcess
  private browser?: Browser

  async start(settings: object = {}): Promise<Page> {
    mkdirSync(join(this.settingsPath, ".."), { recursive: true })
    writeFileSync(this.gamePath, "")
    writeFileSync(this.settingsPath, JSON.stringify({ alertSound: { selected: { kind: "none" } }, gameExePath: this.gamePath, ...settings }))
    this.process = spawn(EXE, { env: { ...process.env, BEANFUN_APPTEST_DIR: this.dir }, stdio: "ignore" })
    await expect(async () => {
      this.browser = await chromium.connectOverCDP("http://127.0.0.1:9251", { timeout: 2000 })
    }).toPass({ timeout: 40_000 })
    const page = this.browser?.contexts()[0]?.pages()[0]
    if (!page) throw new Error("the launcher window has no page")
    await page.route("**/wails/runtime", async (route) => {
      const { object, method, args } = route.request().postDataJSON()
      if (object !== 1) return route.fallback()
      if (method !== 0) return route.abort()
      this.clipboard = args.text
      return route.fulfill({ json: true })
    })
    return page
  }

  async watchWindow(picture: string) {
    mkdirSync(SHOTS, { recursive: true })
    const output = await runScript("watchWindow.ps1", ["-Title", "Beanfun Launcher", "-Picture", join(SHOTS, `${picture}.png`)])
    return async (): Promise<WindowColor[]> => {
      await expect.poll(output, { timeout: 45_000 }).toMatch(/done|no window/)
      return [...output().matchAll(/^(\d+) ([\d,]+)\r?$/gm)].map(([, ms, rgb]) => ({ ms: Number(ms), rgb: rgb ?? "" }))
    }
  }

  async approveScan() {
    await fetch(`${SERVER}/approve`, { method: "POST" })
  }

  async setGameServer(state: "open" | "close") {
    await fetch(`${SERVER}/game/${state}`, { method: "POST" })
  }

  async listenForSound(seconds: number) {
    const output = await runScript("loudness.ps1", ["-ProcessId", String(this.process?.pid), "-Seconds", String(seconds)])
    return async () => {
      await expect.poll(output).toContain("peak")
      return Number(/peak (\S+)/.exec(output())?.[1])
    }
  }

  takeNotifications(): string[] {
    const args = [...SCRIPT_ARGS, join(import.meta.dirname, "toasts.ps1"), "-AppId", APP_ID]
    return execFileSync("powershell.exe", args, { encoding: "utf8" }).split(/\r?\n/).filter(Boolean)
  }

  async startedGame(): Promise<unknown> {
    return (await fetch(`${SERVER}/started`)).json()
  }

  async unexpected(): Promise<unknown> {
    return (await fetch(`${SERVER}/unexpected`)).json()
  }

  savedSettings(): string {
    return readFileSync(this.settingsPath, "utf8")
  }

  log(): string {
    return readFileSync(join(this.dir, "Local/beanfun-launcher/launcher-dev.log"), "utf8")
  }

  async stop() {
    await this.browser?.close()
    if (this.process?.pid && this.process.exitCode === null) {
      const closed = new Promise((resolve) => this.process?.once("exit", resolve))
      spawnSync("taskkill", ["/pid", String(this.process.pid), "/t", "/f"])
      await closed
    }
    this.takeNotifications()
    this.removeToastRegistration()
    await expect(() => rmSync(this.dir, { recursive: true, force: true })).toPass({ timeout: 30_000, intervals: [250] })
  }

  private removeToastRegistration() {
    const registered = spawnSync("reg", ["query", TOAST_KEY, "/v", "CustomActivator"], { encoding: "utf8" }).stdout
    const guid = /\{[0-9a-f-]{36}\}/i.exec(registered)?.[0]
    if (!guid) return
    execFileSync("reg", ["delete", `${CLASSES}\\CLSID\\${guid}`, "/f"], { stdio: "ignore" })
    execFileSync("reg", ["delete", TOAST_KEY, "/f"], { stdio: "ignore" })
  }
}

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" })
}

export const test = base.extend<{ app: App; showLog: boolean }>({
  showLog: [true, { option: true }],
  app: async ({ showLog }, use, testInfo) => {
    const app = new App()
    await use(app)
    if (showLog && testInfo.status !== testInfo.expectedStatus) console.log(app.log())
    const unexpected = await app.unexpected().catch(() => ["the fake server did not answer"])
    await app.stop()
    expect(unexpected).toEqual([])
  },
})
