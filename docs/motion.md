# Motion

What moves in the launcher UI, how long it takes, and how each case is
built. The styles are in `frontend/src/motion.css`. Everything is CSS; no
animation library and no JavaScript timers.

## Timings

One set of custom properties on `:root`, used by every case below:

| Property | Value | Used for |
|---|---|---|
| `--motion-enter-duration` | 200ms | Something appearing or opening |
| `--motion-exit-duration` | 150ms | Something leaving or closing |
| `--motion-enter-easing` | `ease-out` | Paired with the enter duration |
| `--motion-exit-easing` | `ease-in` | Paired with the exit duration |
| `--motion-shift` | 16px | How far an entering page rises |
| `--motion-sheet-enter-duration` | 250ms | The full-page dialog sliding up |
| `--motion-sheet-exit-duration` | 180ms | The full-page dialog sliding down |

A new animation uses these properties, not its own numbers.

## What animates

| Case | Opening | Closing |
|---|---|---|
| Account group body (`LoginGroup`) | Height grows from 0, 200ms | Height shrinks to 0, 150ms |
| 看全部 in 近期提醒 (`UpcomingDialog`) | Height grows from 0, 200ms | Height shrinks to 0, 150ms |
| Settings section (`SettingsSection`) | Height grows from 0, 200ms | Height shrinks to 0, 150ms |
| Settings page and the page under it (`App`) | The entering page fades in and rises 16px, 200ms | The leaving page disappears at once |
| Confirm dialog (`ConfirmDialog`) | Fades in, 200ms | Fades out, 150ms |
| Full-page dialog (`FullPageDialog`) | Slides up from the bottom edge of the window, 250ms, fully opaque; the backdrop fades in | Slides back down out of the window, 180ms; the backdrop fades out |

Going back from settings is the same switch the other way: the home or
login page is the entering page and rises, the settings page disappears.
A leaving page does not fade: both pages are opaque and share one cell, so
a cross-fade showed the text of one through the other for 50–100ms.

Nothing animates when the app starts. The page-switch start style only
applies while the other page is in the DOM and hidden, and the settings
page is not rendered until it is first opened.

## Account group: grid rows

The group body is `.collapsible`, a one-row grid that goes from
`grid-template-rows: 1fr` to `0fr`. Its only child has
`min-block-size: 0` and `overflow: clip` with a 4px
`overflow-clip-margin`, so the focus ring of a control at the bottom edge
is not cut off. The spacing above the list is
padding one level further in, because padding on the clipped child would
keep the row from reaching 0.

The body stays mounted when collapsed. The `inert` attribute both selects
the collapsed style and takes the cards out of the tab order and the
accessibility tree at once; `visibility: hidden` follows when the
transition ends. The toggle carries `aria-expanded` and `aria-controls`.
The read-failure hint under the header sits outside the body, so it still
shows on a collapsed group ([query-errors.md](query-errors.md)).

The #154 experiment measured four ways to do this in Chromium 160 at
480×640. `interpolate-size`, `<details>` with `::details-content` and grid
rows all moved every frame in one direction with the content below in
step, and reversed from the current height when toggled again mid-way.
Base UI's Collapsible took 367ms to open with a non-monotonic height. Grid
rows was chosen: it needs no JavaScript and no change to the header
markup. In the app it measures 200ms to open (12 frames, largest step 14%
of the height) and 151ms to close (9 frames, largest step 18%), with the
gap to the next group constant on every frame.

## Settings section: `<details>`

A collapsible settings section is a native `<details>`. The height of
`::details-content` goes from 0 to `auto` with
`interpolate-size: allow-keywords`, and `content-visibility` follows with
`allow-discrete` so the content stays visible while it closes. The section
only has a heading in its `<summary>` and no buttons, so it does not need
the markup the account group uses. Opened by a click it measured 49px to
559px in about 200ms, growing on every sample.

## Settings page: `hidden` and a start style

`App` renders `.page-stack`, a one-cell grid, with each page as a `.page`
in the same cell. The stack sits in the scroll container under the title
bar; the bar is outside the stack and does not take part in the switch
([title-bar.md](title-bar.md)). The page that is not showing has `hidden` and `inert`.
The leaving page is `display: none` from the first frame, and
`@starting-style` gives the entering page the frame it animates from.

`.page-stack` has `overflow: clip` so the 16px shift never makes the
scroll container's content taller; the measured scroll height only takes
the two pages' own values and the layout width does not change. The
document itself does not scroll.

The home or login page stays mounted, as before
([query-errors.md](query-errors.md)). The settings page is first rendered
when it is first opened. After that it stays in the DOM while closed, and
each opening gives it a new React key, so it starts from fresh state and
reads its queries again exactly as when it used to be mounted on open.
While closed its queries stay subscribed, so the alert sound list, which
refetches on window focus, is still read each time the window gets focus.

Opening moves focus to 返回, or to the section header when settings was
opened for one section. Going back returns
focus to the control that opened the settings page, if it is still on the
page. It is not when settings was opened from 前往設定 on a failed launch,
because closing settings clears that error and its button; focus then
falls to the document, as it did before #154.

Measured: the entering page's opacity runs 0 to 1 in 200ms and its shift
16px to 0; the leaving page is `display: none` on the first frame.

## Full-page dialog: native `<dialog>`

`FullPageDialog` is a `<dialog>` that covers the window. The caller opens
it with `showModal()`; 返回 is a submit button in a
`<form method="dialog">`. The header sticks to the top of the scrolling
area and is inside it, so arrow keys scroll while 返回 has the focus. The browser provides the modal
behaviour: the rest of the page is inert, Esc closes it, and focus goes
back to the control that opened it. The component adds no role, focus
trap or key handler.

The dialog covers the page's title bar and makes it inert, so it renders
its own `TitleBar`, last in its DOM and first on screen. The first
focusable element is still the dialog's 返回
([title-bar.md](title-bar.md)).

The entry uses `@starting-style`; the exit transitions `display` and
`overlay` with `allow-discrete` so the dialog stays in the top layer
while it slides out. `::backdrop` is `bg-scrim/30` and fades.

The dialog slides the full height of the window (`translate: 0 100%` to
none) and does not fade: a 16px rise with a fade was tried first and read
as a fade, not as a sheet coming up. It has its own two durations because
it travels the whole window; 250ms and 180ms were picked by eye in a
480×640 window against 300/200, 200/150 and 150/100. Measured with the
first pair tried (300/200): the top edge at 473px after 50ms, 165px after
150ms and 0 at the end; on Esc it slides down and `display` becomes `none`
when it has left, and focus is back on the opener.

The dialog is sized by `inset: 0` with automatic width and height, not
viewport units. Its `display`
comes from `.full-page-dialog[open]`; a display utility passed in
`className` would keep a closed dialog rendered over the window, so layout
goes on the children.

## Reduced motion

Handled per rule with `@media (prefers-reduced-motion: no-preference)`,
never with a global duration override:

- Account group and settings section: no transition. The body opens and closes in one frame.
- Page switch: the fade stays, the 16px shift is left out.
- Dialog: no slide; it fades in and out in place with the enter and exit
  durations.

On Windows this follows Settings → Accessibility → Visual effects →
Animation effects.

## What macOS `task dev` does not show

`task dev` on macOS runs WKWebView. It has no `overlay` property, so the
dialog closes without its exit fade there. Safari also does not focus a
button when it is clicked, so going back from settings after opening it
with the mouse leaves focus on the page instead of on the gear. Check
both on Windows.

## Tests

- `frontend/src/App.test.tsx`: the home page stays mounted, hidden and
  inert while settings is open; settings is hidden and inert after going
  back; `focus()` is called on 返回 and on the gear; nothing but the home
  page is rendered before the first visit. jsdom lets `focus()` land on an
  inert or hidden element, so these do not prove the element could take
  focus at that moment.
- `frontend/src/pages/HomePage.test.tsx`: a collapsed group keeps its
  cards in the DOM inside an inert body and expands again; the
  read-failure hint is outside the inert body.
- `frontend/src/components/FullPageDialog.test.tsx`: the dialog is a
  native `<dialog>` named by its title with a `method="dialog"` close
  control, which comes before the title bar's buttons.

jsdom runs no CSS transitions and has no `showModal()`
(`frontend/src/test/setup.ts` stands in for it), so the tests
cover structure and attributes only. Durations, frame-by-frame movement,
tab order, Esc and focus return were measured in Chromium with Playwright
for #154 and are not part of `npm test`.
