import { chromium } from "@playwright/test"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { SHOTS } from "./launcher"

const COLUMNS = 4

function figure(folder: string, file: string): string {
  const image = readFileSync(join(folder, file)).toString("base64")
  return `<figure><figcaption>${file.replace(".png", "")}</figcaption><img src="data:image/png;base64,${image}"></figure>`
}

export default async function drawContactSheets() {
  if (!existsSync(SHOTS)) return
  const browser = await chromium.launch()
  const themes = readdirSync(SHOTS, { withFileTypes: true }).filter((entry) => entry.isDirectory())
  for (const { name: theme } of themes) {
    const folder = join(SHOTS, theme)
    const figures = readdirSync(folder)
      .toSorted((a, b) => a.localeCompare(b))
      .map((file) => figure(folder, file))
    const page = await browser.newPage({ viewport: { width: COLUMNS * 500, height: 700 } })
    await page.setContent(
      `<style>body{margin:10px;display:grid;grid-template-columns:repeat(${COLUMNS},480px);gap:16px;font:20px sans-serif;background:#888}figure{margin:0}</style>${figures.join("")}`,
    )
    await page.screenshot({ path: join(SHOTS, `..`, `screens-${theme}.png`), fullPage: true })
  }
  await browser.close()
}
