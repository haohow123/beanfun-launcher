import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const build = join(import.meta.dirname, "../../build")

function icoFrames(file: string): { size: number; image: Buffer }[] {
  const data = readFileSync(file)
  return Array.from({ length: data.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + i * 16
    const start = data.readUInt32LE(entry + 12)
    return { size: data[entry] || 256, image: data.subarray(start, start + data.readUInt32LE(entry + 8)) }
  })
}

describe("應用程式圖示", () => {
  it("icon.ico 含 Windows 會用到的小尺寸，包括 24px", () => {
    const sizes = icoFrames(join(build, "windows/icon.ico")).map(({ size }) => size)
    expect(sizes.toSorted((a, b) => a - b)).toEqual([16, 20, 24, 32, 48, 64, 128, 256])
  })

  it("標題列的圖示就是 icon.ico 的 32px 那一張", () => {
    const frame = icoFrames(join(build, "windows/icon.ico")).find(({ size }) => size === 32)
    const titleBarIcon = readFileSync(join(import.meta.dirname, "assets/app-icon-32.png"))
    expect(frame?.image.equals(titleBarIcon)).toBe(true)
  })

  it("產生 icon 的 task 不會用 appicon.png 覆寫 icon.ico", () => {
    const taskfile = readFileSync(join(build, "Taskfile.yml"), "utf8")
    expect(taskfile).toContain(`-windowsfilename ""`)
    expect(taskfile).not.toMatch(/-windowsfilename\s+\S*icon\.ico/)
  })
})
