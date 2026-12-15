import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const input = JSON.parse(readFileSync(0, "utf8"));

const projectCopy =
  process.env.CLAUDE_PROJECT_DIR &&
  join(
    process.env.CLAUDE_PROJECT_DIR,
    ".claude",
    "hooks",
    "no-new-comments.mjs",
  );
if (
  projectCopy &&
  existsSync(projectCopy) &&
  resolve(projectCopy) !== resolve(fileURLToPath(import.meta.url))
)
  process.exit(0);

const file = input.tool_input?.file_path ?? "";
const ext = /\.([A-Za-z0-9]+)$/.exec(file)?.[1]?.toLowerCase() ?? "";
const kinds = {
  slash: ["go", "ts", "tsx", "js", "jsx", "mjs", "cjs", "css"],
  hash: ["ps1", "psm1", "sh", "yml", "yaml", "toml", "py"],
  html: ["html"],
};
const kind = Object.keys(kinds).find((k) => kinds[k].includes(ext));
if (!kind) process.exit(0);

const directive =
  /^(\/\/go:|\/\/ ?\+build|\/\/nolint|\/\/\/ <reference|#!|#requires|# yaml-language-server)|(oxlint|eslint)-disable|@ts-expect-error|prettier-ignore/i;
const commentPattern = {
  slash: /^(\/\/|\/\*|\*(\s|\/|$))|(^|\s)\/\/|(^|\s)\/\*|\{\/\*/,
  hash: /^(#|<#)|\s#\s/,
  html: /<!--/,
}[kind];

function commentLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) => line && !directive.test(line) && commentPattern.test(line),
    );
}

const tool = input.tool_input ?? {};
const before =
  input.tool_name === "Write"
    ? existsSync(file)
      ? readFileSync(file, "utf8")
      : ""
    : (tool.old_string ?? "");
const after =
  input.tool_name === "Write" ? (tool.content ?? "") : (tool.new_string ?? "");
const existing = new Set(commentLines(before));
const added = commentLines(after).filter((line) => !existing.has(line));
if (added.length === 0) process.exit(0);

console.log(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: [
        "不新增註解（CLAUDE.md）。這次會新增：",
        ...added.slice(0, 5).map((line) => `  ${line}`),
        "原因寫進命名、結構、測試、commit 訊息或 PR 說明；要跟別處保持一致的規則用測試守。只是保留或搬動既有註解的話，把原本那行也放進 old_string。編譯和 lint 指令（//go:build、oxlint-disable-next-line）不算註解。",
      ].join("\n"),
    },
  }),
);
