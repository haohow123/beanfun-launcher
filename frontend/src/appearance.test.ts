import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const frontend = join(import.meta.dirname, "..")
const tokens = readFileSync(join(frontend, "node_modules/@haohow123/design-language/tokens.css"), "utf8")
const goSource = readFileSync(join(frontend, "../appearance.go"), "utf8")

function goRGB(name: string): string {
  const m = new RegExp(String.raw`${name}\s*=\s*application\.NewRGB\(0x(\w\w), 0x(\w\w), 0x(\w\w)\)`).exec(goSource)
  return m ? `#${m[1]}${m[2]}${m[3]}` : "missing"
}

describe("視窗起始底色跟 design-language 的 --page 一致", () => {
  const page = /--page:\s*light-dark\((#\w{6}),\s*(#\w{6})\)/.exec(tokens)
  it("淺色", () => expect(goRGB("pageLight")).toBe(page?.[1]))
  it("深色", () => expect(goRGB("pageDark")).toBe(page?.[2]))
})
