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

Every entry point checks for a login before anything else: before the
game path, before looking for a game window, before any request. Without
one it returns `ErrLoginRequired`, so a logged-out user is told to log in,
not to fix a game path they may not need to touch. `LaunchAccount` gets
this from whichever of `Launch` and `SpawnGame` it calls.

Tests: `TestLauncherService_*_NoSession` and
`TestLauncherService_*_GameExeMissing_NoSessionStillTakesPrecedence` in
`internal/launcher/service_test.go`.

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

## Errors the frontend matches

`errGameAlreadyRunning` carries the needle `already running`; see
[errors.md](errors.md).
