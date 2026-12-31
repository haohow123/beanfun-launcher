import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const frontend = join(import.meta.dirname, "..")
let outDir = ""
let css = ""

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), "css-build-"))
  const vite = join(frontend, "node_modules", "vite", "bin", "vite.js")
  const result = spawnSync(
    process.execPath,
    [vite, "build", "--mode", "production", "--outDir", outDir, "--emptyOutDir", "--logLevel", "error", "--bypass-lock"],
    {
      cwd: frontend,
      encoding: "utf8",
    },
  )
  if (result.status !== 0) throw new Error(`vite build failed: ${result.stderr}`)
  const assets = join(outDir, "assets")
  css = readdirSync(assets)
    .filter((name) => name.endsWith(".css"))
    .map((name) => readFileSync(join(assets, name), "utf8"))
    .join("\n")
}, 120_000)

afterAll(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true })
})

describe("正式版 CSS 保留原生 light-dark()，scheme-dark 區塊裡的字才會跟著換色", () => {
  it("顏色 token 沒有被改寫成 --lightningcss-light／--lightningcss-dark", () => {
    expect([...new Set(css.match(/--lightningcss-[a-z]+/g))]).toEqual([])
  })

  it("--text 仍是 light-dark()", () => {
    expect(css.match(/--text:[^;}]*/)?.[0]).toMatch(/^--text:\s*light-dark\(/)
  })
})
