import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const build = join(import.meta.dirname, "../../build")

function icoSizes(file: string): number[] {
  const data = readFileSync(file)
  const count = data.readUInt16LE(4)
  return Array.from({ length: count }, (_, i) => data[6 + i * 16] || 256).toSorted((a, b) => a - b)
}

describe("應用程式圖示", () => {
  it("icon.ico 含 Windows 會用到的小尺寸，包括 24px", () => {
    expect(icoSizes(join(build, "windows/icon.ico"))).toEqual([16, 20, 24, 32, 48, 64, 128, 256])
  })

  it("產生 icon 的 task 不會用 appicon.png 覆寫 icon.ico", () => {
    const taskfile = readFileSync(join(build, "Taskfile.yml"), "utf8")
    expect(taskfile).toContain(`-windowsfilename ""`)
    expect(taskfile).not.toMatch(/-windowsfilename\s+\S*icon\.ico/)
  })
})
