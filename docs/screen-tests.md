# Screen tests

`frontend/e2e/` opens the built frontend in Chromium, light and dark, with a
fake backend. It clicks through each screen, checks what is shown and takes a
screenshot. Nothing real is involved: no account, no settings file, no
scheduled task and no server.

- Run: `npm run test:screens` in `frontend/`. The first time, install the
  browser with `npx playwright install --only-shell chromium`.
- Results are in `frontend/e2e-results/` (not tracked): one image per state
  under `shots/`, and all of them on `screens-light.png` and
  `screens-dark.png`.
- On a pull request, the `Screens` job attaches those two images to the run.
  They are not zipped, so they open on a phone.

## Rules

- `fakeBackend.ts` answers every call the frontend makes through Wails. A call
  with no fake answer fails the test, and so does a request to any outside
  host. The banner image is replaced by a drawing.
- The answers use the generated binding classes, so a change in the Go types
  fails the type check.
- The clock is fixed at `NOW`, so dates do not change the screenshots.
- Accounts, passwords and webhooks in the tests are made up. Never copy one
  from a real run.
- A new or changed screen state gets a test here with a `shot`.

## What it does not cover

- The Go code, the real window, notifications, sound, and starting the game.
- WebView2 itself: Chromium is the same engine, but not the same build.
- Screenshots are looked at by a person. There is no pixel comparison, since
  text is drawn differently on Linux and Windows.
