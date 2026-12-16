# Launching the game

How `LauncherService` (`internal/launcher/service.go`) turns a click on an
account into a running, logged-in game. The game-path checks are in
[game-path.md](game-path.md), the signature and window-identity checks in
[beanfun-login-protocol.md](beanfun-login-protocol.md#executable-trust).

## Entry points

- `SpawnGame` fetches an OTP and starts the game with the SID and OTP as
  arguments.
- `SpawnGameClean` starts the game with no arguments; the user picks an
  account later.
- `Launch` types the SID and OTP into the login form of a game window that
  is already open.
- `LaunchAccount` is what an account's button calls. It looks for a game
  window: with one it calls `Launch`, without one `SpawnGame`. If the
  window disappears during `Launch` (`NoWindow`), it falls back to
  `SpawnGame`; if one appears during `SpawnGame` (`errGameAlreadyRunning`),
  it falls back to `Launch`. It falls back once, never back and forth.
- `GetOTP` fetches an OTP and returns it for the user to paste.

## The login check comes first

`SpawnGame`, `SpawnGameClean`, `Launch` and `GetOTP` check for a login
before anything else: before the game path, before looking for a game
window, before any request. Without one they return `ErrLoginRequired`,
so a logged-out user is told to log in, not to fix a game path they may
not need to touch. `LaunchAccount` only looks for a window and then
calls `Launch` or `SpawnGame`, which run the check.

Tests (`internal/launcher/service_test.go`): `_NoSession` for `Launch`,
`SpawnGame` and `LaunchAccount`;
`_GameExeMissing_NoSessionStillTakesPrecedence` for `Launch` and
`SpawnGame`.

## A session that expires during a launch

`SpawnGame`, `Launch` and `GetOTP` take a snapshot of the login's client
and session first and use that client for the OTP fetch. When the fetch
reports the session expired, they end the login with
`EndSessionIfCurrent(loginID, client)`, passing the snapshot client. If
the user logged that login in again while the request was in flight, the
new client is current and survives; only the expired one is dropped. All
three call sites must pass the snapshot client, not look the login up
again.

Test: `TestLauncherService_SessionExpired_EndsOnlyTheSnapshotClient` in
`internal/launcher/service_expired_test.go`.

## Game exit watcher

After a spawn, `runGameWatcher` (`internal/launcher/watcher.go`) tells the
frontend when the game is gone by emitting `game:state-changed` with
`Running: false`. It has two phases:

1. Wait for the game window, polling every 500 ms for up to 60 s. If no
   window appears, it emits `Running: false`, so the UI does not stay in
   the running state `SpawnGame` reported. When the watcher starts with a
   known window, this phase is skipped and the window is not looked up.
2. Wait for the window's process to exit, then emit `Running: false`. If
   the wait fails for any reason other than cancellation, it emits anyway.

The watcher does not emit `Running: true`; `SpawnGame` already did. A
cancelled watcher (a newer spawn replaced it, or the app is shutting
down) returns without emitting.

Tests: `TestRunGameWatcher_*` in `internal/launcher/watcher_test.go`.

## Startup

`NewLauncherService` looks for a game window, and if one is open, starts
the exit watcher on it, so restarting the launcher while the game runs
still ends in a correct state. That watcher can emit at once, so
`main.go` must call `launcher.SetEventEmitter` before
`launcher.NewLauncherService`; otherwise the event goes to the no-op
emitter and is lost. `TestMainInstallsEmitterBeforeService` checks the
order in `main.go`.

## Errors the frontend matches

`errGameAlreadyRunning` carries the needle `already running`; see
[errors.md](errors.md).
