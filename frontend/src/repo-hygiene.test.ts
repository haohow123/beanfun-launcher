import { spawnSync, execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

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

  function decide(toolName: string, toolInput: Record<string, string>, cwd = repo): string {
    const result = spawnSync(process.execPath, [hook], {
      input: JSON.stringify({ tool_name: toolName, tool_input: toolInput, cwd }),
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
    ["改了程式卻留著上面的舊註解", edit("x.go", `${slash} old\nconst a = 1`, `${slash} old\nvar a = 1`), "deny"],
    ["改的地方跟舊註解隔著別的程式", edit("x.go", `${slash} old\na := 1\nb := 1`, `${slash} old\na := 1\nb := 2`), "allow"],
    ["在舊註解上面加程式", edit("x.go", `${slash} old\na := 1`, `b := 1\n\n${slash} old\na := 1`), "allow"],
    ["刪掉註解", edit("x.go", `${slash} old\na := 1`, "a := 1"), "allow"],
    ["網址不算註解", edit("frontend/src/x.ts", "a()", 'a("https:' + slash + 'example.org")'), "allow"],
    ["字串裡的斜線不算註解", edit("x.go", "a()", `a("see ${slash}go:build")`), "allow"],
    ["字串後面的註解要算", edit("x.go", "a()", `a("x") ${slash} why`), "deny"],
    ["Markdown 標題不算", edit("docs/x.md", "x", "# title\nx"), "allow"],
  ])("%s", (_name, toolInput, expected) => {
    expect(decide("Edit", toolInput)).toBe(expected)
  })

  it("Write 新檔帶 JSDoc 會被擋", () => {
    expect(decide("Write", { file_path: join(repo, "frontend/src/new-file.ts"), content: "/** why */\nexport const a = 1\n" })).toBe("deny")
  })

  describe("在真的 repo 裡", () => {
    const before = `package maple\n\n${slash} statusInterval is how often the heartbeat\n${slash} re-probes game servers.\nconst statusInterval = 2 * time.Minute\n`
    const after = before.replace("const", "var")
    const withoutComment = "package maple\n\nvar statusInterval = 2 * time.Minute\n"
    let dir = ""
    const file = () => join(dir, "service.go")
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t", ...args], { cwd: dir })
    const commit = (command: string) => decide("Bash", { command }, dir)

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "comment-hook-"))
      git("init", "-q")
      writeFileSync(file(), before)
      git("add", ".")
      git("commit", "-q", "-m", "x")
    })
    afterEach(() => rmSync(dir, { recursive: true, force: true }))

    it("只改 const 那個字，也看得到它上面的註解", () => {
      expect(decide("Edit", { file_path: file(), old_string: "const statusInterval", new_string: "var statusInterval" })).toBe("deny")
    })

    it("整個檔案重寫也一樣", () => {
      expect(decide("Write", { file_path: file(), content: after })).toBe("deny")
      expect(decide("Write", { file_path: file(), content: withoutComment })).toBe("allow")
    })

    it("用腳本改完再 commit，一樣會被擋", () => {
      writeFileSync(file(), after)
      expect(commit("git add service.go && git commit -m x")).toBe("deny")
      expect(commit("git commit -am x")).toBe("deny")
      git("add", ".")
      expect(commit("git commit -m x")).toBe("deny")
    })

    it("用腳本新增的檔案帶註解，commit 會被擋", () => {
      writeFileSync(join(dir, "new.go"), `package maple\n\n${slash} why\nvar a = 1\n`)
      expect(commit("git add -A; git commit -m x")).toBe("deny")
    })

    it("註解一起刪掉就能 commit", () => {
      writeFileSync(file(), withoutComment)
      expect(commit("git add -A && git commit -m x")).toBe("allow")
    })

    it("沒有要 commit 就不檢查", () => {
      writeFileSync(file(), after)
      expect(commit("git status")).toBe("allow")
    })
  })
})
