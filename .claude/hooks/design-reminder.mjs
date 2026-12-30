import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const packageDir = process.argv[2]
if (!packageDir) process.exit(0)

function readInput() {
  try {
    return JSON.parse(readFileSync(0, "utf8"))
  } catch {
    return {}
  }
}

const input = readInput()
const file = (input.tool_input?.file_path ?? "").replaceAll("\\", "/")
if (!/\/src\/.*\.(tsx|css)$/.test(file) || file.includes("/node_modules/")) process.exit(0)
if (!existsSync(join(packageDir, "DESIGN.md")) || !existsSync(join(packageDir, "package.json"))) process.exit(0)

const marker = join(tmpdir(), `design-language-reminder-${input.session_id}`)
if (existsSync(marker)) process.exit(0)
writeFileSync(marker, "")

const design = readFileSync(join(packageDir, "DESIGN.md"), "utf8")
const rules = /<!-- 速查:開始 -->\n([\s\S]*?)\n<!-- 速查:結束 -->/.exec(design)?.[1]
if (!rules) process.exit(0)

const parts = (version) => version.split(".").map(Number)
const newer = (a, b) => {
  const [x, y] = [parts(a), parts(b)]
  const i = x.findIndex((n, at) => n !== y[at])
  return i !== -1 && x[i] > y[i]
}

function updateNotice() {
  const pkg = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"))
  const remote = process.env.DESIGN_LANGUAGE_REMOTE ?? "https://github.com/haohow123/design-language.git"
  const result = spawnSync("git", ["ls-remote", "--tags", remote], { encoding: "utf8", timeout: 4000 })
  if (result.status !== 0) return ""
  const latest = [...result.stdout.matchAll(/refs\/tags\/v(\d+\.\d+\.\d+)$/gm)].map((m) => m[1]).reduce((best, v) => (newer(v, best) ? v : best), pkg.version)
  if (latest === pkg.version) return ""
  return `\n\ndesign-language 有新版 v${latest}，這個專案裝的是 v${pkg.version}。動手前先告訴使用者，並附上發版說明：https://github.com/haohow123/design-language/releases/tag/v${latest}。要不要升級由使用者決定；升級是另一個 PR，不要混進現在的工作。`
}

console.log(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      additionalContext: `要改畫面（.tsx 或 .css）。這個專案遵守共用的設計語言，動手前照下面的規則檢查要寫的東西：\n${rules}${updateNotice()}`,
    },
  }),
)
