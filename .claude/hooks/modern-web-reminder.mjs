import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const input = JSON.parse(readFileSync(0, "utf8"))
const file = (input.tool_input?.file_path ?? "").replaceAll("\\", "/")
if (!/\/frontend\/src\/.*\.(tsx|css)$/.test(file)) process.exit(0)

const marker = join(tmpdir(), `beanfun-launcher-modern-web-reminder-${input.session_id}`)
if (existsSync(marker)) process.exit(0)
writeFileSync(marker, "")

console.log(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      additionalContext:
        "要改 launcher 的畫面（frontend/src 的 .tsx 或 .css）。動手前先用 modern-web-guidance skill 查這個需求有沒有 HTML 屬性、CSS 或瀏覽器內建功能可以直接做到，有的話照指南用，不要自己用 JS 模擬；前端跑在 WebView2（Chromium）。讀完指南後也回頭看要改的檔案裡有沒有該換掉的舊寫法。要改的是畫面長什麼樣（版面、層次、間距、視覺）的話，動手前先用 frontend-design skill，或請 ui-ux-designer subagent 提案；做完再請它檢查。",
    },
  }),
)
