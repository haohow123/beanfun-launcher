# beanfun-launcher

A personal third-party launcher for Beanfun (遊戲橘子) games, rewriting existing community launchers because I want full control over what touches my game credentials.

## Why this project exists

Existing community launchers (e.g., pungin/Beanfun) work, but they require trusting someone else's code with my Gamania account login. This project is a from-scratch rewrite where I audit every line and own every dependency.

## Tech stack

- Wails v3 — desktop shell, uses native WebView2 on Windows
- Go — backend for HTTP calls to Beanfun API, game launching, Win32 DLL injection
- React + TypeScript + Vite — frontend
- Tailwind + shadcn/ui — UI library (to be added later)
- Locale_Remulator — pre-built C++ DLLs (LRHookx32.dll, LRHookx64.dll) for region emulation. We integrate via injection; we don't author the DLL code.

## Platforms

- Dev: macOS
- Target deploy: Windows 10/11

## Non-negotiable security principles

These are the reason this project exists. Never violate:

1. Never store passwords in plain text. Use OS keyring (macOS Keychain / Windows DPAPI) via a vetted library.
2. Network connections ONLY to the endpoints listed below. No telemetry, analytics, or "phone home" endpoints.
    - Account credentials, tokens, OTPs and account identifiers go only to the Gamania endpoints.
    - A feature that contacts a non-Gamania endpoint is off by default, and only the user can turn it on.
    - Adding an endpoint means updating this list, README.md § Security principles and PRIVACY.md in the same PR, and running `security-reviewer` on that PR.
    - Launcher HTTPS (Go, `internal/beanfun`, `internal/maple`):
        - `tw.beanfun.com`: the portal (session key, account list, OTP, QR finalize), plus a `HEAD /` connectivity check when every game-server probe fails.
        - `login.beanfun.com`: QR login.
        - `auth.games.gamania.com`: reached only by following the portal's redirect. Until mid-December 2026 this was `tw.newlogin.beanfun.com`.
        - Redirects during login: only over HTTPS, and only to `beanfun.com`, `gamania.com` or a host below them (`internal/beanfun/redirect.go`), because Beanfun changes the login host without notice. The connectivity check follows no redirect.
    - WebView: `tw.hicdn.beanfun.com` serves the home page banner image.
    - Game-server TCP probe: connections to `202.80.104.24` and `202.80.104.27` on port `8484` are permitted **for status detection only** (`internal/maple/status.go`). These IPs are Gamania-owned MapleStory login servers (two of the `.24-29` range the TMSBug_v2 Discord bot tracks); the launcher sends TCP SYN, on success closes immediately, no application data transmitted. Update the IP list in `gameServerHosts` if Gamania rotates them.
    - Game process, not the launcher: the launched MapleStory connects to `tw.login.maplestory.beanfun.com:8484`, which the launcher passes as a launch argument.
    - Discord reminders (#144), off by default: `discord.com` and `discordapp.com`, plain or with a `ptb.` or `canary.` prefix, `/api/webhooks/…` and `/api/v<N>/webhooks/…` only. The connection comes from the embedded windows-discord-reminders PowerShell, run as the normal user, and only while the launcher is open, 提醒 is set to Discord and a webhook is saved. Scheduled tasks installed by 0.5.0 are removed at startup, which turns reminders on instead; until the removal works they still send. It sends only messages built from the list in use (text, role mentions, the link to the latest poll), and after posting a poll reads the webhook's own details (`GET` on the same URL) for the server ID in the poll's link.
    - Default reminder list (#237): `GET https://haohow123.github.io/windows-discord-reminders/preset.json`, this one URL, by the launcher (Go, `internal/reminders`), redirects refused, only while the user has chosen the default list: at startup, every 6 hours while the launcher is open, and on 顯示清單, 顯示預設清單, 預設清單, 立即更新 or 重試. 停用, or switching to a list of their own, stops it. Nothing about the user or their config is sent, and a webhook or role in the download is dropped.
    - User's browser, not the launcher: 開啟 reminders 網頁 opens `https://haohow123.github.io/windows-discord-reminders/`; 下載新版 and 開啟下載頁 (#280) open `https://github.com/haohow123/beanfun-launcher/releases/latest`. The launcher itself never contacts `github.com`: it does not look for a newer version, compare versions or download one.
    - Known gap: the WebView has no Content-Security-Policy. Apart from the redirect rules, code review enforces this list, not the code itself.
3. Clear sensitive data from memory as soon as possible. Tokens used to launch a game are zeroed after launch.
4. No third-party login providers. Direct to Gamania only.
5. Prefer Go standard library and small focused packages. Reject dependencies that bundle unnecessary network capability.
6. No auto-updater that pulls binaries without signature checks.

## File structure (target)

````
beanfun-launcher/
├── main.go              # Wails v3 app entry
├── frontend/            # React + Vite
├── internal/
│   ├── beanfun/         # Gamania API client
│   ├── launcher/        # Game process launching + DLL injection
│   ├── secrets/         # Keychain/DPAPI wrappers
│   └── locale/          # Locale_Remulator integration
├── build/               # Wails build outputs
└── docs/                # Architecture, threat model, ADRs
````

## Development workflow

Use `task` (go-task) as the canonical entry point — it wraps `wails3` with this project's `build/config.yml` and a pinned Vite port (9245). Bare `wails3 dev` works as a fallback but skips both.

- `task dev` — run with hot reload
- `task build` — build for the current OS
- `task windows:build` — cross-compile Windows binary (the deploy target)
- All Go code passes `gofmt` and `golangci-lint run`
- Tests are table-driven; use `httptest` for HTTP, mocks for keyring
- Tests never use real data: no real account, settings folder, scheduled task or server. A new or changed screen state gets a screen test in `frontend/e2e` (`npm run test:screens`, see `docs/screen-tests.md`), so I can review it from a phone. Before a PR that changes Go code or the window, run `npm run test:app` on Windows: the real window against a fake Beanfun. No test may need me: no login, no QR scan, no look at a window. What cannot be automated is written down as a known gap in the PR.
- No new code comments, and delete the old ones in any block you change. Test files are no exception. Put the reason in names, structure, tests, commit messages and PR descriptions; a rule that must stay in step with other code gets a test. Specs and the reasons behind rules go in `docs/<topic>.md` in this repo, changed in the same PR as the code, not in the GitHub Wiki. Before deleting an old comment that states a rule, check that `docs/` has it; if not, move it there in the same PR. Compiler directives such as `//go:build` are not comments. This repo is developed on two machines, so the rule lives here and not only in each machine's global CLAUDE.md. `.claude/hooks/no-new-comments.mjs` denies an Edit or Write that adds a comment line or leaves an old comment directly above a changed line, and checks the same again on `git commit`.
- Language: identifiers, commit messages and PRs in English; UI text, user-facing errors, issues and vitest test names in Traditional Chinese.
- Tracked files contain no email addresses or local user paths (`C:\Users\…`, `/home/…`). `frontend/src/repo-hygiene.test.ts` scans `git ls-files`; a placeholder that has to stay goes on its allowlist.
- Fix what `npm run lint` reports by changing the code. A lint skip (`oxlint-disable-next-line rule -- reason`, `//nolint`) or turning a rule off is the last resort, only when no code change can satisfy the rule, and needs my OK first; remove existing skips when you can. `frontend/src/source-hygiene.test.ts` rejects any rule not on its allowlist, which is empty.
- Frontend: if an HTML attribute, CSS or a built-in browser feature can do it, don't emulate it in JS. The frontend runs in WebView2 (Chromium). Check the `modern-web-guidance` skill before writing UI code, and also review the files you touch for patterns its guides replace. Before opening a PR that touches `frontend/src`, run `npx -y modern-web-guidance@latest legacy-scan frontend/src`: fix the findings in scope, open an issue for the rest. `.claude/hooks/modern-web-reminder.mjs` reminds once per session on the first Edit or Write of a `.tsx` or `.css` file under `frontend/src`; nothing enforces the rule.
- React 19 is the baseline. When you touch a file under `frontend/src`, review the `useEffect` calls in it: a side effect caused by a user action or a finished request (refetch, navigate, toast) belongs in that event handler or the mutation's `onSuccess`, not in an effect that watches state; setup and cleanup tied to one DOM node can be a ref callback that returns its cleanup; subscribing to an external source (Wails events) and unsubscribing is what an effect is for. Fix what is in scope in the same PR and list the rest on #205, which tracks the remaining effects and closes when all are reviewed. Server state stays in TanStack Query: no `use()` with Suspense for data, no form actions next to mutations, no React Compiler, unless I ask.
- Colours, fonts, surfaces and the UI design rules come from [design-language](https://github.com/haohow123/design-language) (`frontend/node_modules/@haohow123/design-language/DESIGN.md`). Use its roles (`text-warning`, `bg-panel`…), never Tailwind palette colours; `npm run lint` runs `design-check-colors`. A missing role or rule goes into design-language, not this repo.
- Before changing how a screen looks or behaves (layout, hierarchy, spacing, interaction, copy), use the `frontend-design` skill or ask the `ui-ux-designer` subagent for a proposal, and have it review the screenshots after. `.claude/hooks/modern-web-reminder.mjs` repeats this on the first UI edit of a session.
- UI limits a design works within:
    - The window is fixed at 480×640 and cannot be resized. There is no URL or history; the page shown depends on state in `frontend/src/App.tsx`.
    - Pages live in `frontend/src/pages`, components in `frontend/src/components`.
    - `docs/ui-mockups.md` records earlier UI decisions, by pass, so an older pass can state a size or style a later one replaced; the reminder screens' decisions are in `docs/reminders.md` § Screens. A proposal that contradicts one says so; it does not silently override it.
    - Content on the banner image uses `scheme-dark` and re-specifies `color`; anything that blends into the page stays outside it.
- Browser target: the latest Evergreen WebView2 (part of Windows 11; when it is missing the launcher says where to get it). Use Chromium features without fallbacks for older Chromium, Firefox or Safari. `task dev` on macOS runs WKWebView (Safari's engine), which lacks some of them, so check Chromium-only UI on Windows.
- This project tracks the latest Wails. Before starting a task, check for an open `升級 Wails 到 …` issue (`gh issue list --search 'in:title "升級 Wails 到"'`) and mention it to me if one exists. `.github/workflows/wails-version-watch.yml` opens or updates that issue every Monday. Bump the Go module, `@wailsio/runtime` and the `wails3` CLI in `.github/workflows/release.yml` together, to the same version. If the new Wails raises the `go` directive, check that the golangci-lint pinned in `.github/workflows/ci.yml` was built with at least that Go.

## Git workflow

When making changes, Claude Code should:

1. Make working-tree changes.
2. Stage relevant files (`git add <paths>`).
3. Run `git status` and `git diff --cached`, show me the diff (per atomic commit).
4. Propose commit message(s), splitting into atomic commits when logically separate.
5. Chain through: commit → next commit → ... → push → open PR in one continuous sequence, showing each commit's diff stat + message for visibility but not gating on a response between steps.
6. Stop and wait only at PR open — for CI + my explicit "ok merge". The "ok merge" gate is non-negotiable; never `gh pr merge --auto`.

Never push to `main` directly.

## Branching workflow

This repo follows GitHub Flow. All changes — features, fixes, docs, chores — go through a feature branch and PR, never directly to `main`.

When starting a task:

1. Sync local main: `git switch main && git pull --ff-only`
2. Branch off main: `git switch -c <prefix>/<short-name>`
   - Prefixes: `feat/`, `fix/`, `chore/`, `docs/`, `refactor/`
   - Short-name in kebab-case (e.g. `feat/beanfun-login`, `fix/keychain-error-handling`)
3. Do the work; commits follow the Git workflow above.
4. Push with upstream tracking: `git push -u origin <branch>`
5. Open PR: `gh pr create --base main --head <branch> --title "..." --body "..."`. Title imperative, single line; body explains the why.
6. Wait for the human to review and merge — Claude Code never merges PRs.

After merge:

7. `git switch main && git pull --ff-only`
8. `git branch -d <merged-branch>`. Origin's copy goes automatically — the repo has
   `deleteBranchOnMerge` enabled. Note `gh pr merge --delete-branch` abandons the remote deletion
   too if the local delete fails, which it does while a worktree still holds the branch: remove the
   worktree first.

Rules:

- Never commit directly to `main`.
- Never force-push to any branch shared with origin.
- One PR = one logical change. Split unrelated work into separate branches/PRs.

## Subagents

Four custom subagents live in `.claude/agents/`:

- **security-reviewer** — read-only audit of credential and network code. Invoke after any change to auth, secrets, or network logic.
- **go-win32-specialist** — Win32 syscall and DLL injection expert. Invoke when working on `internal/launcher` or `internal/locale`.
- **test-writer** — table-driven Go test generator. Invoke when adding test coverage.
- **ui-ux-designer** — read-only UI and UX design proposals and reviews, with the `frontend-design` skill preloaded. Invoke before changing how a screen looks or behaves and again on the screenshots afterwards. The file is design-language's `examples/ui-ux-designer.md`, copied unchanged: project limits go in this file under Development workflow, not in the agent. The skill comes from the `frontend-design` plugin, which is installed per machine, not in this repo; without it the agent works from DESIGN.md alone and says so.

## Out of scope

- Cross-platform support (macOS is dev-only; Linux not targeted)
- Auto-update from internet
- Game patches or mods (launch only)
