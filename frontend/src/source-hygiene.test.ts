import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const root = join(import.meta.dirname, "..")

function isInvisible(code: number): boolean {
  if (code < 0x20) return code !== 0x09 && code !== 0x0a && code !== 0x0d
  if (code >= 0x7f && code <= 0xa0) return true
  if (code >= 0x200b && code <= 0x200f) return true
  if (code >= 0x202a && code <= 0x202e) return true
  if (code >= 0x2066 && code <= 0x2069) return true
  return [0xad, 0x2028, 0x2029, 0xfeff].includes(code)
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.(ts|tsx|css|html|json)$/.test(entry.name) ? [path] : []
  })
}

describe("原始碼裡沒有看不見的字元", () => {
  const files = [...sourceFiles(join(root, "src")), join(root, "index.html")]
  it("有掃到檔案", () => expect(files.length).toBeGreaterThan(10))
  it.each(files.map((f) => [f.slice(root.length), f]))("%s", (_name, file) => {
    const text = readFileSync(file, "utf8")
    const bad = Array.from({ length: text.length }, (_, i) => ({ code: text.charCodeAt(i), i }))
      .filter(({ code }) => isInvisible(code))
      .map(({ code, i }) => `U+${code.toString(16).padStart(4, "0")} at ${i}`)
    expect(bad).toEqual([])
  })
})

describe("跳過 lint 的指令", () => {
  const allowed: string[] = []
  const files = ["src", "e2e", "e2e-app"].flatMap((folder) => sourceFiles(join(root, folder)))
  it("只用 next-line、附原因，而且規則在允許清單裡", () => {
    const bad = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/(?:oxlint|eslint)-disable(\S*)\s+(\S+)(\s+--\s+\S)?/g)]
        .filter(([, kind, rule, reason]) => kind !== "-next-line" || !allowed.includes(rule ?? "") || !reason)
        .map(([line]) => `${file.slice(root.length)}: ${line}`),
    )
    expect(bad).toEqual([])
  })
})

describe("標題列的拖曳區", () => {
  const nativeRegion = ["app", "region"].join("-")
  const files = sourceFiles(join(root, "src"))
  const css = readFileSync(join(root, "src", "index.css"), "utf8")

  it("原始碼不用瀏覽器原生的拖曳區屬性", () => {
    expect(files.length).toBeGreaterThan(10)
    expect(files.filter((file) => readFileSync(file, "utf8").includes(nativeRegion)).map((file) => file.slice(root.length))).toEqual([])
  })

  it("標題列用 Wails 的拖曳屬性", () => {
    expect(css).toMatch(/\.app-titlebar\s*\{\s*--wails-draggable:\s*drag;\s*\}/)
  })

  it("標題列裡的按鈕、連結與 data-no-drag 不拖曳", () => {
    expect(css).toMatch(/\.app-titlebar button,\s*\.app-titlebar a,\s*\.app-titlebar \[data-no-drag\]\s*\{\s*--wails-draggable:\s*no-drag;\s*\}/)
  })
})
