import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const input = JSON.parse(readFileSync(0, "utf8"));
const tool = input.tool_input ?? {};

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

const kinds = {
  slash: ["go", "ts", "tsx", "js", "jsx", "mjs", "cjs", "css"],
  hash: ["ps1", "psm1", "sh", "yml", "yaml", "toml", "py"],
  html: ["html"],
};
const commentPatterns = {
  slash: /^(\/\/|\/\*|\*(\s|\/|$))|(^|\s)\/\/|(^|\s)\/\*|\{\/\*/,
  hash: /^(#|<#)|\s#\s/,
  html: /<!--/,
};
const wholeLinePatterns = {
  slash: /^(\/\/|\/\*|\*(\s|\/|$)|\{\/\*)/,
  hash: /^(#|<#)/,
  html: /^<!--/,
};
const lintSkip =
  /(oxlint|eslint)-disable|\/\/ ?nolint|@ts-(expect-error|ignore|nocheck)|prettier-ignore/i;
const directive =
  /^(\/\/go:|\/\/ ?\+build|\/\/\/ <reference|#!|#requires|# yaml-language-server)/i;

function kindOf(file) {
  const ext = /\.([A-Za-z0-9]+)$/.exec(file)?.[1]?.toLowerCase() ?? "";
  return Object.keys(kinds).find((kind) => kinds[kind].includes(ext));
}

function split(text) {
  return text.split(/\r?\n/).map((line) => line.trim());
}

function isPlain(line) {
  return !lintSkip.test(line) && !directive.test(line);
}

function hasComment(kind, line) {
  const code = line.replace(
    /"(\\.|[^"\\])*"|'(\\.|[^'\\])*'|`(\\.|[^`\\])*`/g,
    '""',
  );
  return wholeLinePatterns[kind].test(line) || commentPatterns[kind].test(code);
}

function addedLines(before, after, keep) {
  const existing = new Set(split(before).filter(keep));
  return split(after).filter(
    (line) => line && keep(line) && !existing.has(line),
  );
}

function changedPlaces(before, after) {
  const dir = mkdtempSync(join(tmpdir(), "no-new-comments-"));
  try {
    const paths = [join(dir, "before"), join(dir, "after")];
    writeFileSync(paths[0], split(before).join("\n"));
    writeFileSync(paths[1], split(after).join("\n"));
    const { stdout } = spawnSync(
      "git",
      ["diff", "--no-index", "--no-color", "--no-ext-diff", "-U0", ...paths],
      { encoding: "utf8", maxBuffer: 1 << 28 },
    );
    return [...stdout.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].map(
      ([, start, count]) => ({
        start: Number(start),
        count: Number(count ?? 1),
      }),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function commentsLeftAbove(kind, before, after) {
  const lines = split(after);
  const left = new Set();
  for (const { start, count } of changedPlaces(before, after)) {
    if (
      count > 0 &&
      lines.slice(start - 1, start - 1 + count).every((line) => !line)
    )
      continue;
    for (
      let i = count > 0 ? start - 2 : start - 1;
      i >= 0 && wholeLinePatterns[kind].test(lines[i]) && isPlain(lines[i]);
      i--
    )
      left.add(i);
  }
  return [...left].sort((a, b) => a - b).map((i) => lines[i]);
}

function git(...args) {
  return execFileSync("git", args, {
    cwd: input.cwd,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function orEmpty(read) {
  try {
    return read();
  } catch {
    return "";
  }
}

function filesToCommit(command) {
  const root = orEmpty(() => git("rev-parse", "--show-toplevel")).trim();
  if (!root || orEmpty(() => git("rev-parse", "-q", "--verify", "MERGE_HEAD")))
    return [];
  const list = (...args) =>
    orEmpty(() => git("-C", root, ...args, "-z"))
      .split("\0")
      .filter(Boolean);
  const addsFirst =
    /\bgit\b[^\n]*\s(add|stage)\s|\bcommit\b[^\n]*\s(-[a-z]*a[a-z]*|--all)\b/.test(
      command,
    );
  const names = addsFirst
    ? [
        ...list("diff", "HEAD", "--name-only", "--diff-filter=d"),
        ...list("ls-files", "--others", "--exclude-standard"),
      ]
    : list("diff", "--cached", "--name-only", "--diff-filter=d");
  return names.filter(kindOf).map((file) => ({
    file,
    before: orEmpty(() => git("show", `HEAD:${file}`)),
    after: addsFirst
      ? readFileSync(join(root, file), "utf8")
      : git("show", `:${file}`),
  }));
}

function filesToEdit() {
  const file = tool.file_path ?? "";
  if (!kindOf(file)) return [];
  const current = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (input.tool_name === "Write")
    return [{ file, before: current, after: tool.content ?? "" }];
  const [from, to] = [tool.old_string ?? "", tool.new_string ?? ""].map(
    (text) => text.replaceAll("\r\n", "\n"),
  );
  const text = current.replaceAll("\r\n", "\n");
  if (!from || !text.includes(from)) return [{ file, before: from, after: to }];
  return [
    {
      file,
      before: text,
      after: tool.replace_all
        ? text.replaceAll(from, () => to)
        : text.replace(from, () => to),
    },
  ];
}

function decide(permissionDecision, heading, found, advice) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision,
        permissionDecisionReason: [
          heading,
          ...found.slice(0, 8).map((line) => `  ${line}`),
          advice,
        ].join("\n"),
      },
    }),
  );
  process.exit(0);
}

const command = tool.command ?? "";
const isShell = input.tool_name === "Bash" || input.tool_name === "PowerShell";
if (isShell && !/\bgit\b[^\n|;&]*\scommit\b/.test(command)) process.exit(0);

const files = isShell ? filesToCommit(command) : filesToEdit();
const find = (search) =>
  files.flatMap(({ file, before, after }) =>
    search(kindOf(file), before, after).map((line) =>
      isShell ? `${file}: ${line}` : line,
    ),
  );

const added = find((kind, before, after) =>
  addedLines(before, after, (line) => isPlain(line) && hasComment(kind, line)),
);
if (added.length > 0)
  decide(
    "deny",
    "不新增註解（CLAUDE.md）。這次會新增：",
    added,
    "原因寫進命名、結構、測試、commit 訊息或 PR 說明；要跟別處保持一致的規則用測試守。編譯指令（例如 //go:build）不算註解。",
  );

const left = find(commentsLeftAbove);
if (left.length > 0)
  decide(
    "deny",
    "改到的程式上面還留著舊註解（CLAUDE.md：改到那段程式時順手刪掉）：",
    left,
    "先看 docs/ 有沒有寫到這個理由，沒有就搬過去，再把註解和程式一起改。",
  );

const skips = isShell
  ? []
  : find((_kind, before, after) =>
      addedLines(before, after, (line) => lintSkip.test(line)),
    );
if (skips.length > 0)
  decide(
    "ask",
    "要新增跳過 lint 的指令。這是最後手段，只有改程式真的無解時才用（CLAUDE.md）：",
    skips,
    "先試著改程式讓 lint 通過；真的無解才請使用者同意。",
  );
