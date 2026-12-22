# UI mockups

Source of truth for the front-end layout before code lands. Add a new
section whenever a non-trivial UI change is in flight — mermaid
diagram first, then implement.

The diagrams own *shape* (layout, hierarchy, which controls live
next to which). Tailwind class names and pixel-exact sizes live in
the code; this file owns the intent so a reviewer doesn't need to
run the app to follow a UI PR.

---

## HomePage — account card

Status pill + primary CTA on a flat row; no avatar block.

Earlier iterations briefly experimented with per-account coloured
avatars but the unit was wrong: the `(sname, sid)` rows are game-side
sub-accounts of a Beanfun login, so giving each one a distinct
identity colour was misleading. Stripped back to plain typography for
the row. Since #122 several Beanfun logins can be active at once; the
Beanfun-level identity lives on the group header (see Pass 5), not on
the card.

```mermaid
flowchart TB
    subgraph card [Account card — .panel, no hover since the card is not clickable]
        direction TB
        subgraph header [Header row — flex items-start justify-between gap-3]
            direction LR
            namestack["sname (semibold)<br/>sid (muted xs code)"]
            pill["status pill<br/>top-right<br/>state-coloured /15 bg"]
        end
        hint["(optional) muted hint<br/>'若沒帶入,點欄位再試一次'<br/>shows after launchStatus=success"]
        err["(optional) destructive text<br/>raw error message<br/>shows after launchStatus=error"]
        fallback["(optional) fallback OTP block<br/>code + 複製 button"]
        actions["Action row — justify-end gap-2<br/>[複製帳密 outline] [帶入帳密 SOLID primary]"]
    end
```

### Status pill colour map

| State       | Label      | Classes (design-language roles)                            |
|-------------|------------|------------------------------------------------------------|
| `launching` | 進入中…     | `border-info/40 bg-info/15 text-info`                      |
| `running`   | 遊戲執行中  | `border-success/40 bg-success/15 text-success`             |
| `fallback`  | 手動貼上    | `border-warning/40 bg-warning/15 text-warning`             |
| `error`     | 失敗       | `border-destructive/40 bg-destructive/15 text-destructive` |
| `idle`      | (no pill)  | —                                                          |

The roles switch with the light/dark theme, so no `dark:` classes.

---

## HomePage — overall card layout (Pass 3)

```mermaid
flowchart TB
    subgraph card [Card — w-full max-w-lg]
        direction TB
        subgraph hdr [CardHeader — flex items-start justify-between gap-3]
            direction LR
            titleblock["CardTitle 遊戲帳號<br/>CardDescription '按啟動遊戲開遊戲...'"]
            logoutbtn["[登出] outline sm<br/>top-right, shrink-0"]
        end
        spawnbtn["[ 啟動遊戲 ] solid primary, full-width"]
        spawnerr["(optional) spawn error text"]
        accountlist["Account list — V3a cards"]
    end
```

Pass 3 only moves the **登出** button. It previously sat at the bottom
of `CardContent` (centred, outline) and stole vertical space below
the account list. Moved to the top-right corner of `CardHeader` as a
small outline button — small target, always within thumb reach, no
longer pushes the visible content down. The bottom `CardContent`
block now ends with the account list.

`CardHeader` becomes a flex row so the title/description block can
sit on the left and grow, while the button sits on the right and
keeps a fixed size (`shrink-0`).

---

## HomePage — banner-led app shell (Pass 4)

After alpha.24 the centred `Card` made the app feel like a modal
dialog: one tile floating in mostly-empty 1024×768 default Wails
window. Pass 4 drops the Card chrome and replaces it with a
single-column app layout, with a game-branded hero at the top and
content stacked below.

Window is fixed at **480 × 720** in `main.go` to match the content
density.

```mermaid
flowchart TB
    subgraph win [Wails window 480×720]
        direction TB
        subgraph shell [AppShell — 50px titlebar, drag region]
            apptitle["'Beanfun Launcher' (muted)"]
        end
        subgraph hero [Hero section — banner bg + content overlay]
            direction TB
            heroLayer["bg: gradient (placeholder for real banner URL)<br/>linear-gradient overlay fades bottom 12px into body bg"]
            subgraph heroRow [flex justify-between]
                direction LR
                gameblock["h1 '新楓之谷 MapleStory' white drop-shadow<br/>● 伺服器狀態 (TODO open API)"]
                logoutbtn["[登出] outline sm<br/>bg-background/80 backdrop-blur"]
            end
        end
        subgraph body [Body section — flex-col gap-3 px-4 pb-4, solid bg]
            direction TB
            spawn["[ 啟動遊戲 ] solid primary full-width"]
            spawnerr["(optional) spawn error text"]
            label["'分帳' muted xs label"]
            list["Account list (V3a cards)"]
        end
    end
```

### Notable details

- **No more Card** anywhere on HomePage. The Card / CardHeader /
  CardContent imports are dropped; the page is just two stacked
  `<section>`s.
- **Title bar**. The diagram shows the title bar inside AppShell, as it
  was built then. It is now `TitleBar`, rendered once by `App` above
  every page: 32px with the window buttons on Windows, 50px on macOS
  ([title-bar.md](title-bar.md)).
- **AppShell prop**. `mainClassName` overrides the default centred
  layout. Every page now passes `flex-col` to stack its hero / body
  top to bottom ([title-bar.md](title-bar.md) § Page shell).
- **Banner image**. Loaded at runtime from the Beanfun CDN
  (`https://tw.hicdn.beanfun.com/beanfun/WebImage/<asset>`) so
  it comes from a Gamania host on the CLAUDE.md endpoint list and
  we don't bundle Gamania artwork into a public repo. CSS
  multi-background stacks the image *on top of* a warm fallback
  gradient (`linear-gradient(to bottom right, #fb923c, #f59e0b,
  #ef4444)`); when the image layer 404s the gradient takes over
  with no JS or onError plumbing. Update `BANNER_URL` in `Hero.tsx`
  when MapleStory rotates its hero banner, and check
  `backgroundPosition` with it: the window shows about 70% of a
  1920×420 image, anchored left because the character and the logo
  are on the left. Art with its weight in the centre needs another
  anchor.
- **Logout button** keeps the same handler but moves into the hero
  row, glassy `bg-background/80 backdrop-blur` so it stays legible
  on top of bright banner art.
- **Server status dot + "(TODO)"** is a deliberate visual
  placeholder so the slot is reserved before the open-API hook
  lands.

### Single game by design

The user explicitly scoped this app to MapleStory only — multi-game
is *not* a goal. So the layout treats the *page* as the game's
home screen rather than carving the game out as one container
among many. If priorities change later, the hero becomes a
per-game block and gets repeated in a list.

### Hero is shared by LoginPage too

The same `<Hero>` component renders on `LoginPage` (no `action` →
no 登出 button — the user isn't logged in yet) so the visual
continuity from login → home doesn't break at the page boundary.
LoginPage's QR card is dropped in favour of a centred QR + prompt
text sitting under the hero, matching HomePage's flat-section
shape.


---

## HomePage — one group per Beanfun login (Pass 5, #122)

Several Beanfun logins can stay active at once (up to 5, each with up
to 5 MapleStory sub-accounts), so the account list is grouped by
login and each group collapses. The window stays 480 × 640 and the
body stays a single flex column: the groups are stacked sections, not
side-by-side tiles, so the Bento switch to Grid does not apply here.

```mermaid
flowchart TB
    subgraph win [Wails window 480×640]
        direction TB
        subgraph hero [Hero — unchanged]
            direction LR
            gameblock["h1 + ● 伺服器狀態"]
            logoutall["[全部登出] outline sm, glassy"]
        end
        subgraph body [Body — flex-col gap-3 px-4 pb-4]
            direction TB
            spawn["[ 啟動(可切換帳號) ] full-width"]
            notice["(optional) warning banner<br/>'<label> 的登入已失效' + ✕"]
            subgraph g1 [LoginGroup — expanded]
                direction TB
                h1row["header row — flex items-center gap-2<br/>▾ chevron · label · ✎ · N 個遊戲帳號 · [登出] right"]
                cards1["Account cards (unchanged V3a cards)"]
            end
            subgraph g2 [LoginGroup — collapsed]
                h2row["▸ chevron · label · ✎ · N 個遊戲帳號 · [登出]"]
            end
            add["row — flex items-center gap-2<br/>[＋ 新增 Beanfun 帳號] outline sm<br/>disabled at 5 logins, followed by a muted reason"]
        end
    end
```

### Notable details

- **Group label** is the login's `MainAccountID` (from the
  `echo_token` reply) shown as the first two and last two characters
  around `***`, or 「帳號 N」 when none is available. The raw value
  never reaches the frontend; it is written to the local launcher log
  at login so a group can be traced back to an account.
- **Rename** (#132): the ✎ after the label turns it into an input of
  at most 12 characters. Enter or leaving the field saves, Esc
  cancels, and an empty name brings the default label back. The name
  is kept in `settings.json` under the account's `MainAccountID`, so
  the same account shows it on its next login. A login without a
  `MainAccountID` keeps its name only until it logs out or expires.
- **Default expansion**: every group starts expanded, because the
  masked label alone doesn't say which account a group is; the game
  accounts underneath do. A user's own toggle lives in memory only.
- **Logout**: each header's 登出 ends that login only; the hero
  button becomes 全部登出.
- **Session ended**: keep-alive ending one login removes only that
  group and shows the warning banner; when the last login ends, the app
  returns to LoginPage with 「<label> 的登入已失效，請重新掃碼」.
- **Add account** opens LoginPage over the home screen with a
  「← 返回」 link; a successful scan adds a group instead of replacing
  the current login. Scanning an account that is already logged in
  replaces that group in place.

---

## Discord reminders (#144)

The mockup is the canvas 「launcher：接下來 7 天」 linked in #144, not this
file. What each screen says and when is in [reminders.md](reminders.md).
On the home screen the reminder card sits between 啟動(可切換帳號) and the
login groups.
