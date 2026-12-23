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

## Whole-app tests

`npm run test:app` in `frontend/` builds the launcher with the `apptest` build
tag, opens its real window on Windows and uses it: QR login, copying the
credentials, starting the game, a second login, the default reminder list,
notifications, the alert sound, and the window colour from the moment it opens.
Notifications are read back from Windows, and the sound counts only if Windows
measures it coming from the launcher. It takes about 40 seconds and
needs nobody at the computer. CI only checks that this build compiles, so run
it before opening a pull request that changes Go code or the window.

With the tag, everything outside the launcher is replaced:

- HTTP: every connection goes to a fake server inside the process
  (`internal/apptest`). A host or a path it does not know fails the test.
- Files: settings, logs and WebView2 data go to a temporary folder.
- The game: the registry and open game windows are not read, and starting it
  only records the arguments.
- Scheduled tasks, Discord and the browser: the reminder scripts really run
  only for a dry run and for a Windows notification.
- The clipboard is not written: the test catches the call, so this holds only
  under `npm run test:app`, not when the test build is opened by hand.
- Notifications are sent and read under the test build's own name. They and the
  registration are deleted afterwards.

`internal/apptest/shipped_test.go` fails if a normal build contains any of it.

## What they do not cover

- Clicking a notification, its icon, and typing into a game that is already open.
- The administrator prompt: the test build runs as the normal user.
- Whether Beanfun has changed its real pages.
- Screenshots are looked at by a person. There is no pixel comparison, since
  text is drawn differently on Linux and Windows.
