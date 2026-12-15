import { spawnSync, execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const repo = join(import.meta.dirname, "..", "..")

const allowedEmails = ["noreply@anthropic.com", "you@email.com", "git@github.com"]
const allowedUsers = ["a"]

function findLeaks(text: string): string[] {
  const emails = [...text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g)]
    .map(([email]) => email)
    .filter((email) => !allowedEmails.includes(email))
  const paths = [...text.matchAll(/(?:\b[A-Za-z]:)?[\\/](?:Users|home)[\\/]+([A-Za-z0-9][^\\/\s"'`]*)/gi)]
    .filter(([, user]) => !allowedUsers.includes(user ?? ""))
    .map(([path]) => path)
  return [...emails, ...paths]
}

describe("被 commit 的檔案沒有 email 或本機路徑", () => {
  it("找得到 email 和本機路徑", () => {
    expect(findLeaks(["someone", "example.org"].join("@"))).toHaveLength(1)
    expect(findLeaks(["C:", "Users", "someone", "x"].join("\\"))).toHaveLength(1)
    expect(findLeaks(["", "home", "someone", "x"].join("/"))).toHaveLength(1)
    expect(findLeaks(["C:", "Users", "a"].join("\\\\"))).toEqual([])
  })

  it("全部檔案都乾淨", () => {
    const files = execFileSync("git", ["ls-files", "-z"], { cwd: repo, encoding: "utf8" }).split("\0").filter(Boolean)
    expect(files.length).toBeGreaterThan(50)
    const leaks = files.flatMap((file) => {
      const path = join(repo, file)
      if (!existsSync(path)) return []
      const bytes = readFileSync(path)
      if (bytes.includes(0)) return []
      return findLeaks(bytes.toString("utf8")).map((leak) => `${file}: ${leak}`)
    })
    expect(leaks).toEqual([])
  })
})

describe("no-new-comments hook", () => {
  const hook = join(repo, ".claude", "hooks", "no-new-comments.mjs")

  function decide(toolName: string, toolInput: Record<string, string>): string {
    const result = spawnSync(process.execPath, [hook], {
      input: JSON.stringify({ tool_name: toolName, tool_input: toolInput }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: repo },
      encoding: "utf8",
    })
    expect(result.status).toBe(0)
    if (!result.stdout.trim()) return "allow"
    const output = JSON.parse(result.stdout) as { hookSpecificOutput: { permissionDecision: string } }
    return output.hookSpecificOutput.permissionDecision
  }

  const slash = "/".repeat(2)
  const edit = (file: string, oldText: string, newText: string) => ({ file_path: join(repo, file), old_string: oldText, new_string: newText })

  it.each([
    ["TS 新增行註解", edit("frontend/src/x.ts", "a()", `${slash} why\na()`), "deny"],
    ["Go 行尾註解", edit("x.go", "a := 1", `a := 1 ${slash} why`), "deny"],
    ["JSX 註解", edit("frontend/src/x.tsx", "<div />", "{/* why */}\n<div />"), "deny"],
    ["HTML 註解", edit("frontend/index.html", "<body>", "<!-- why -->\n<body>"), "deny"],
    ["PowerShell 註解", edit("x.ps1", "Get-Date", "# why\nGet-Date"), "deny"],
    ["YAML 註解", edit(".github/workflows/x.yml", "on: push", "# why\non: push"), "deny"],
    ["Go 編譯指令", edit("x.go", "package main", `${slash}go:build windows\n\npackage main`), "allow"],
    ["新增跳過 lint 要問使用者", edit("frontend/src/x.ts", "a()", `${slash} ${["oxlint", "disable", "next", "line"].join("-")} no-x -- why\na()`), "ask"],
    ["新增 nolint 要問使用者", edit("x.go", "a := 1", `a := 1 ${slash} nolint`), "ask"],
    [
      "保留既有的跳過 lint",
      edit("frontend/src/x.ts", `${slash} ${["eslint", "disable"].join("-")} x\na()`, `${slash} ${["eslint", "disable"].join("-")} x\nb()`),
      "allow",
    ],
    ["保留既有註解", edit("x.go", `${slash} old\na := 1`, `${slash} old\na := 2`), "allow"],
    ["刪掉註解", edit("x.go", `${slash} old\na := 1`, "a := 1"), "allow"],
    ["網址不算註解", edit("frontend/src/x.ts", "a()", 'a("https:' + slash + 'example.org")'), "allow"],
    ["Markdown 標題不算", edit("docs/x.md", "x", "# title\nx"), "allow"],
  ])("%s", (_name, toolInput, expected) => {
    expect(decide("Edit", toolInput)).toBe(expected)
  })

  it("Write 新檔帶 JSDoc 會被擋", () => {
    expect(decide("Write", { file_path: join(repo, "frontend/src/new-file.ts"), content: "/** why */\nexport const a = 1\n" })).toBe("deny")
  })
})
