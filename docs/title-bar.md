# Title bar

The strip at the top of the window: what it is on each platform, how the
window is dragged, and how the page under it is laid out. The component is
`frontend/src/components/layout/TitleBar.tsx`; the window options are in
`main.go`.

## Why the launcher draws its own

Windows colours the native title bar from the system setting, so a light
app under a dark system (or the other way round) had a bar that did not
match the page. On Windows the window is frameless and the launcher draws
the bar itself, in the page colour.

## Window options

| Option | Value | Why |
|---|---|---|
| `Frameless` | `true` on Windows only | Removes the native title bar. Wails keeps the caption, system-menu and minimise-box window styles, so the taskbar button, the Alt+Space menu and the minimise animation stay. On macOS `Frameless` hides the traffic lights and drops the `Mac.TitleBar` settings, so it stays off there. |
| `MaximiseButtonState` | `ButtonDisabled` | The window cannot be resized, so it must not maximise either. This also greys the green button on macOS. |
| `DisableResize` | `true` | Unchanged. With it Wails does no edge hit-testing in the page. |

`DisableFramelessWindowDecorations` stays unset: it would remove the
shadow and the Windows 11 rounded corners. `NonClientRegionSupport` stays
unset: dragging does not use `app-region`.

The window is still 480×640. Frameless, all of it is the page.

## What the bar is on each platform

`frontend/src/lib/platform.ts` reads `navigator.platform`. It is
synchronous, so the first render already has the right bar.
`System.IsWindows()` from the Wails runtime is not used: Wails injects the
value it reads after navigation has finished, which is after React's first
render.

| Platform | Bar |
|---|---|
| Windows | 32px, `bg-page`, no border or shadow. On the left the app icon at 16px and the text "Beanfun Launcher" (`text-xs`, `text-dim`, not a heading), and two buttons on the right. |
| macOS (`task dev`) | 50px, no buttons. It matches `InvisibleTitleBarHeight: 50` in `main.go`; the left padding keeps the text clear of the traffic lights. |
| Anything else | Not rendered. |

## App icon (Windows)

The native title bar showed the app icon, so the launcher's own shows it
too. `frontend/src/assets/app-icon-32.png` is the 32px image inside
`build/windows/icon.ico`, byte for byte, drawn at 16px so it stays sharp
up to 200% scaling. It is a copy because the Vite dev server does not
serve files outside `frontend/`.

- `alt=""`: the name is in the text next to it.
- `draggable={false}`: otherwise a press on the icon drags the picture
  instead of the window.
- macOS title bars have no app icon, so the bar there has none.

## Window buttons (Windows)

- Two native `<button type="button">`: 最小化 calls `Window.Minimise()`,
  關閉視窗 calls `Window.Close()`. The name is in `aria-label` and
  `title`. 關閉 alone is the dialog's close control, so the window's is
  關閉視窗.
- No maximise button.
- They sit in a `<fieldset>` named 視窗控制, which gives them the group
  role.
- Each is 46×32 with square corners, flush with the top right corner of
  the window. They are not the shadcn `Button`: its rounded corners and
  pressed offset do not suit a control on the window edge.
- 最小化: `bg-hover` on hover, `bg-slot` when pressed. 關閉視窗:
  `bg-danger-solid` with `text-on-danger-solid` on hover.
- The focus outline is drawn inwards (`-outline-offset-2`), because an
  outline drawn outwards is cut off by the window edge.
- While 關閉視窗 is hovered its focus outline takes the colour of the
  text on the red fill (`hover:outline-on-danger-solid`). The usual
  highlight colour on that red has a contrast of about 1.1:1.
- Closing the last window ends the app, the same as the native close
  button did.

The buttons call the `Window` methods from `onClick`. Wails's `wml-window`
attributes are not used: the runtime scans for them once when the document
loads, before React has rendered the buttons.

## Dragging

`.app-titlebar` in `frontend/src/index.css` sets
`--wails-draggable: drag`. The Wails runtime listens for the mouse on the
window and starts a native window move when the element under the pointer
has that computed value.

A custom property is inherited, so every interactive element inside the
bar has to turn it off again: `button`, `a` and anything marked
`data-no-drag` get `--wails-draggable: no-drag`. Without that a press on a
window button would start a drag. The runtime only looks at the event
target, and an icon inside a button inherits `no-drag` from it.

`-webkit-app-region` is not used anywhere in `frontend/src`. It only works
with `NonClientRegionSupport`, which is off.

On macOS the drag also comes from the native invisible title bar; the two
overlap.

## Where the bar sits

`App` renders a column as tall as the window (`h-dvh`): the bar, and under
it one scroll container that holds `.page-stack`.

- The bar is outside `.page-stack`. A page that is not showing is `hidden`
  and `inert`, and the entering page fades and rises
  ([motion.md](motion.md)); the bar does neither.
- The document does not scroll. The scroll container under the bar does,
  so the scrollbar starts below the bar and 關閉視窗 stays in the corner
  of the window.
- The scroll container is `relative`. An absolutely positioned element
  inside a page (a screen-reader-only label, for one) is then positioned
  inside it; otherwise it is laid out against the document and makes the
  document scroll.
- `.page-stack` is at least as tall as the scroll container, `.page` is a
  flex column and `AppShell` grows in it, so a short page such as the
  login page still fills the window with its background.

### Scrolling from the keyboard

Chromium sends PageDown, Space and the arrow keys to the document when
nothing has focus, and the document no longer scrolls. That is the state
right after the window opens, and after a click on the bar or on empty
page background. No CSS names another element as the one to scroll.

`App` listens for `keydown` on `window`. When the focused element is
`document.body` and the key is Space, PageDown, PageUp, ArrowDown, ArrowUp,
Home or End, it focuses the scroll container, and Chromium's own handling
of that same key press then scrolls it. The container has `tabIndex={-1}`
so that it can be focused from script without joining the tab order, and
no outline.

Other keys are left alone. Shift goes down before Tab; focusing the
container on that Shift made Shift+Tab start from the first element in the
DOM, and in Playwright the window buttons could not be reached backwards.

### DOM order

The bar comes after the pages in the DOM and is moved to the top with
`order-first`. Tab reaches the page's own controls first and the window
buttons last. Native title bar buttons are not in the tab order at all;
these are, at the end, so that they can be used from the keyboard.

### In the full-page dialog

`FullPageDialog` covers the whole window and makes everything outside it
inert, so the bar of the page under it can be neither seen nor used. The
dialog renders its own `TitleBar`. Dragging is decided from the DOM
ancestors of the event target, so a bar inside the dialog works in the top
layer.

The dialog's bar is also last in the dialog's DOM and first on screen.
`showModal()` focuses the first focusable element in the dialog, and that
has to be the dialog's own 關閉, not 最小化.

## Page shell

`AppShell` wraps one page: the settings status banner, then `<main>`. It
has no title bar of its own. `mainClassName` replaces the centred default;
every page passes `flex-col` so that its content starts at the top.
Centring the login page's fixed-height card split the spare height above
and below it, and the page read as sitting low.

## Not done

- The title and icons do not dim when the window loses focus. CSS has no
  selector for it, and a focus/blur listener was left out.
- The dialog's 關閉 and the window's 關閉視窗 are about 20px apart. The
  dialog has no caller yet; its header is unchanged.

## Tests

- `frontend/src/components/layout/TitleBar.test.tsx`: on Windows the bar
  has the icon, the title and exactly 最小化 and 關閉視窗 in the 視窗控制 group,
  each calls only its own `Window` method, there is no maximise, and
  關閉視窗 has the class that changes its outline colour on hover; on
  macOS there are no buttons; elsewhere nothing renders.
- `frontend/src/app-icon.test.ts`: the title bar icon is the 32px image in
  `icon.ico`.
- `frontend/src/App.test.tsx`: there is one bar, outside every `.page`,
  with no `inert` or `hidden` ancestor while settings is open; the pages
  are in a positioned scroll container that does not contain the bar; the
  window buttons are the last buttons in the DOM. With focus on the
  document, each scroll key moves focus to the scroll container, and Tab,
  Shift+Tab, Enter and a letter do not; with focus on a control, PageDown
  leaves it there.
- `frontend/src/components/FullPageDialog.test.tsx`: the dialog has its
  own bar, and its focusable elements are 關閉, 最小化, 關閉視窗 in that
  order.
- `frontend/src/source-hygiene.test.ts`: no file in `frontend/src` uses
  the native drag-region property, and `index.css` has the drag rule and
  the no-drag rule.

jsdom runs no CSS, so sizes, the scroll container and the drag itself are
not covered by `npm test`. In Chromium with Playwright at 480×640, with
`navigator.platform` set to `Win32`, light and dark: the bar is 32px high,
each button is 46×32 with 關閉視窗 ending at x = 480, the document's
scroll height equals its client height on the login, settings and a long
home page, and the login page's shell runs from y = 32 to 640. At 480×400
with nothing clicked, PageDown and then Space scroll a long home page; they
also do after a click on the title; Shift+Tab from the document still
reaches 關閉視窗; and 關閉視窗 focused from the keyboard and hovered has a
white outline on the red fill.

`main.go`'s window options have no test: CI runs `go test` on
`./internal/...` only, and the Windows build proves only that they
compile. Dragging, snapping, Alt+Space, the taskbar, high DPI and the
elevated launcher can only be checked on a Windows machine; those checks
are tracked on issue #174.
