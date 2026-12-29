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
- The clock is fixed, so dates do not change the screenshots: at `NOW`, or at
  the `now` a test passes to `launcher.open`. Data for another date has to come
  with its own `now`. `reminderDay` gives both for each of the five days in
  `src/test/reminderDays.json`, which the vitest tests also use.
- Accounts, passwords and webhooks in the tests are made up. Never copy one
  from a real run.
- A new or changed screen state gets a test here with a `shot`.

## Whole-app tests

`npm run test:app` in `frontend/` builds the launcher with the `apptest` build
tag and uses it on Windows: QR login, copying the credentials, starting the
game, a second login, notifications, the default reminder list, switching the
theme and logging out. It opens the launcher twice, once light for all of that
and once dark for the window colour, and takes about 35 seconds. CI only checks
that this build compiles, so run it before opening a pull request that changes
Go code or the window.

It does not disturb whoever is using the computer:

- The window is real, but `startHidden.ps1` opens it on a separate Windows
  desktop that is never shown, so it cannot appear or take the focus. If that
  desktop cannot be created, the test fails instead of using the visible one.
- Notifications are sent to Windows and read back, with the pop-up turned off
  for the test build's own name.
- The alert sound is set to silent, and the test checks that nothing is heard.
  `npm run test:app:sound` plays a real sound and measures it. Run it before a
  release or after changing the alert sound.

One flow in one launcher is deliberate: it is how the launcher is used, and it
catches one feature breaking the next. When a step fails, the steps after it do
not run.

With the tag, everything outside the launcher is replaced:

- HTTP: every connection goes to a fake server inside the process
  (`internal/apptest`). A host or a path it does not know fails the test.
- Files: settings, logs and WebView2 data go to a temporary folder.
- The game: the registry and open game windows are not read, and starting it
  only records the arguments.
- Scheduled tasks, Discord and the browser: the reminder scripts really run
  only for a dry run and for a Windows notification.
- The clipboard: the test build keeps the text itself and never passes the call
  on to Windows.
- Notifications are sent and read under the test build's own name. They and the
  registration are deleted afterwards.

`internal/apptest/shipped_test.go` fails if a normal build contains any of it.

## What they do not cover

- Clicking a notification, its icon, and typing into a game that is already open.
- The administrator prompt: the test build runs as the normal user.
- Whether Beanfun has changed its real pages.
- Screenshots are looked at by a person. There is no pixel comparison, since
  text is drawn differently on Linux and Windows.
- For about 50 ms, some starts show a dark grey (`18,18,18`) before the page
  colour, in light and dark alike. The cause is not known (#259). The test
  allows exactly that colour, only first and for less than 200 ms.
