# Game-server status

How the launcher decides whether the MapleStory server is up: the dot next
to the title, and the sound and Windows notification when the server comes
back. The code is `Checker` in `internal/maple/status.go`; `MapleService` in
`internal/maple/service.go` runs it. The allowed hosts are listed in
CLAUDE.md, security principle 2.

## When it runs

`NewMapleService` registers a heartbeat that probes once at start and then
every 2 minutes (`statusInterval`). The frontend reads the cached result
with `MapleService.ServerStatus()`; no frontend call triggers a probe.

Two minutes keeps the traffic to Gamania low. The server rarely changes state,
usually around announced maintenance, and the dot is only information: it
blocks nothing, so a late change does no harm.

## One probe cycle

1. Connect over TCP to every host in `gameServerHosts` at once, 3 seconds
   each (`dialTimeout`). If any connects, the server is online and nothing
   else runs.
2. If none connects, send `HEAD https://tw.beanfun.com/` (the canary) with
   a 3-second timeout. `main.go` passes no client, and `NewChecker` then
   makes a private one instead of using `http.DefaultClient`, so the
   canary never carries cookies that other code set there. It follows no
   redirect: any answer below HTTP 500 shows that the network works. If
   the canary fails (no response, or HTTP 500 or above), the launcher's
   own network is the likely problem: the cycle keeps the last status and
   does not update `LastChecked`. A last known status is better than a
   false "offline".
3. If the canary works, wait `offlineConfirmDelay` (10 seconds) and probe
   the hosts again. Any connection means online, which absorbs a short
   blip; still none means offline.

Tests (`internal/maple/status_test.go`): `_AnyHostOnline_MarksOnline`,
`_AllFail_CanaryFail_PreservesLast`, `_AllFail_CanaryOK_FlipsToOffline`
(two passes over every host), `_AllFail_ReverifyRecovers_StaysOnline`.

## Status fields

- `Online`: the result of the last completed cycle.
- `LastChecked`: when the last completed cycle finished.
- `CheckedSince`: when `Online` last changed. The first cycle sets it; a
  cycle with the same result leaves it alone.

Tests: `_StateChangeUpdatesCheckedSince`, `_NoStateChange_KeepsCheckedSince`.

## Callbacks

Windows files the notification under `appName` in `main.go`, which is also the
Wails app name (the AUMID). Changing it makes Windows treat the launcher as a
new app, with its own notification settings.

- `OnServerOnline` plays the alert sound and shows the Windows
  notification (`notifyServerOnline` in `main.go`). It fires only when
  `Online` goes from false to true between two cycles. The first cycle is
  a baseline, not a change, even when it finds the server online;
  otherwise every launcher start would play the sound. Going offline does
  not fire it: the alert is only for "the server is back".
- `OnStatusChanged` pushes the new `Status` to the frontend. It fires on
  the first cycle and on every change in either direction, with the
  values after the update.
- Both run after the lock is released, so a slow callback does not block
  `Status()` readers.

Tests: `_OnServerOnline_FiresOnOfflineToOnline`,
`_OnServerOnline_NotFiredOnInitialProbe`,
`_OnServerOnline_NotFiredOnOnlineToOffline`, `TestCheckStatus_OnStatusChanged`.

## Pushing changes to the frontend

`OnStatusChanged` emits the Wails event `maple:status-changed`
(`StatusChangedEvent`). `frontend/src/queries/mapleStatus.ts` listens for
the same string, written out separately, so `TestStatusChangedEventLiteral`
pins the Go side.

The connection is made in `main.go`. CI compiles `main.go` (the Windows
cross-compile, and `go vet .` in the Windows job) but runs tests only under
`./internal/...`, and removing the connection still compiles. `TestMainEmitWiring`
(`internal/maple/wiring_test.go`) therefore reads `main.go` and fails if any
line in `mainWiringRequired` is gone. It also fails if the file it read is
suspiciously short, so a wrong path cannot pass.
