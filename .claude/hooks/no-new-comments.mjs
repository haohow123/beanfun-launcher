import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const input = JSON.parse(readFileSync(0, "utf8"))

const projectCopy = process.env.CLAUDE_PROJECT_DIR && join(process.env.CLAUDE_PROJECT_DIR, ".claude", "hooks", "no-new-comments.mjs")
if (projectCopy && existsSync(projectCopy) && resolve(projectCopy) !== resolve(fileURLToPath(import.meta.url))) process.exit(0)

const file = input.tool_input?.file_path ?? ""
const ext = /\.([A-Za-z0-9]+)$/.exec(file)?.[1]?.toLowerCase() ?? ""
const kinds = {
  slash: ["go", "ts", "tsx", "js", "jsx", "mjs", "cjs", "css"],
  hash: ["ps1", "psm1", "sh", "yml", "yaml", "toml", "py"],
  html: ["html"],
}
const kind = Object.keys(kinds).find((k) => kinds[k].includes(ext))
if (!kind) process.exit(0)

const lintSkip = /(oxlint|eslint)-disable|\/\/ ?nolint|@ts-(expect-error|ignore|nocheck)|prettier-ignore/i
const directive = /^(\/\/go:|\/\/ ?\+build|\/\/\/ <reference|#!|#requires|# yaml-language-server)/i
const commentPattern = {
  slash: /^(\/\/|\/\*|\*(\s|\/|$))|(^|\s)\/\/|(^|\s)\/\*|\{\/\*/,
  hash: /^(#|<#)|\s#\s/,
  html: /<!--/,
}[kind]

function lines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function addedLines(before, after, keep) {
  const existing = new Set(lines(before).filter(keep))
  return lines(after).filter((line) => keep(line) && !existing.has(line))
}

const tool = input.tool_input ?? {}
const before = input.tool_name === "Write" ? (existsSync(file) ? readFileSync(file, "utf8") : "") : (tool.old_string ?? "")
const after = input.tool_name === "Write" ? (tool.content ?? "") : (tool.new_string ?? "")
const comments = addedLines(before, after, (line) => !lintSkip.test(line) && !directive.test(line) && commentPattern.test(line))
const skips = addedLines(before, after, (line) => lintSkip.test(line))

function decide(permissionDecision, heading, found, advice) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision,
        permissionDecisionReason: [heading, ...found.slice(0, 5).map((line) => `  ${line}`), advice].join("\n"),
      },
    }),
  )
  process.exit(0)
}

if (comments.length > 0)
  decide(
    "deny",
    "不新增註解（CLAUDE.md）。這次會新增：",
    comments,
    "原因寫進命名、結構、測試、commit 訊息或 PR 說明；要跟別處保持一致的規則用測試守。只是保留或搬動既有註解的話，把原本那行也放進 old_string。編譯指令（例如 //go:build）不算註解。",
  )
if (skips.length > 0)
  decide("ask", "要新增跳過 lint 的指令。這是最後手段，只有改程式真的無解時才用（CLAUDE.md）：", skips, "先試著改程式讓 lint 通過；真的無解才請使用者同意。")
