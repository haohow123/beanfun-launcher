# QR login: polling, IP-lock cooldown and keep-alive

How the launcher waits for a QR scan, backs off when beanfun locks the IP,
and keeps a login alive. The code is in `internal/beanfun/service.go`. The
requests themselves are described in
[beanfun-login-protocol.md](beanfun-login-protocol.md).

## The poll loop

`StartQRLogin` fetches a new QR and registers the `beanfun-qr-poll`
heartbeat (`internal/bgtask`). The heartbeat polls `CheckLoginStatus`
right away, then every 2 seconds, with a 30-second timeout per poll.
Starting a new QR stops only the previous QR loop; existing logins and
their keep-alives stay.

The backend owns the cadence. The frontend does not poll:

- `QRStatusNow` returns the cached state and sends no request, so calling
  it costs nothing.
- Every change is pushed as the `beanfun:qr-state-changed` event. The
  frontend still reads `QRStatusNow` once, because a change can be pushed
  before its listener is registered.

Before the first `StartQRLogin`, and after a cancel or reset, the state is
`expired`, which tells the frontend to call `StartQRLogin`.

What each poll does:

| Result | State | Loop |
|---|---|---|
| `Wait Login` | `pending` | keeps polling |
| `Failed` | `retry` | keeps polling |
| `Token Expired` | `expired` | ends; the cached state stays `expired` with no further request |
| `Success`, login installed | `approved` | ends |
| `Success`, but 5 logins already exist and none has the same account | previous status + error | ends |
| `Success`, but finalizing fails | previous status + error | keeps polling, unless the failure is an IP lock |
| Quick connection failure, 1st or 2nd in a row | unchanged | keeps polling |
| Quick connection failure, 3rd in a row or later | previous status + error | keeps polling |
| Timeout, or a TLS certificate that fails verification | previous status + error | keeps polling |
| Unknown or missing `ResultMessage`, bad JSON, HTTP error status, refused redirect | previous status + error | keeps polling |
| IP lock (`KindIPBlocked`) | previous status + error | ends after that one request, and arms the cooldown |

A quick connection failure is a poll that soon ended without a complete
answer: a refused or dropped connection, a failed DNS lookup, or a reply
cut off midway. One blip used to show 登入失敗 until the next poll two
seconds later, so the first two in a row stay hidden
(`qrPollConnectionFailuresBeforeShown`).

Two connection failures show at once instead:

- A timeout. The user has already waited up to 30 seconds for that poll,
  and hiding two would leave the screen silent for over a minute. This
  includes Windows giving up by itself on a server that never answers,
  after about 21 seconds (`WSAETIMEDOUT`, 10060). Go does not report that
  error as a timeout, so `isQuickConnectionErr` checks for it by number.
- A certificate that fails verification. It is not a blip, and it can mean
  that something is intercepting the connection.

Every poll result other than a quick connection failure resets the count,
these two included, and so does a new QR. An error that is already on
screen stays there during the hidden failures. A failed finalize is never
counted: the phone has already confirmed, so it shows at once.

The loop's return value only says whether to poll again; `approved` and
`expired` both end the loop, so the state is what tells them apart.

The state carries a status and an error string, never the `LoginError`
kind. The error string is the only field that could carry a session key
to the frontend, so it goes through `ScrubCredentials` (see
[logging.md](logging.md)).

## Push events

A state is pushed only when it differs from the last one. An unscanned QR
answers `Wait Login` on every poll, and pushing each one would be a poll
in another form.

`main.go` connects the service's `OnQRStateChanged`, `OnSessionEnded` and
`OnLoginsChanged` callbacks to the Wails event bus through `emit`, which
sends only once `readyApp` holds the app. `readyApp.Store(app)` sits
between `application.New` and `app.Run`. `emit` does not use
`application.Get()`: that is non-nil while `application.New` is still
building the event processor, so an emit guarded by it can panic at
startup. `main.go` has no tests of its own and these mistakes still
compile, so `TestMainEmitWiring` scans `main.go` for the connections, for
the absence of `application.Get()`, and for `application.New`,
`readyApp.Store(app)` and `app.Run` appearing in that order.

## Bound methods

Every exported method of `LoginService` is bound to the frontend, so
exporting or renaming one changes what the WebView can call.
`TestLoginService_BoundMethodSet` lists the exact set.

## Superseded attempts

`StartQRLogin`, `CancelQRLogin` and `Reset` each start a new generation,
and a poll belongs to the generation it was registered in.
`bgtask.Stop` cancels a poll without waiting for it, so a poll can finish
after its attempt was replaced. A poll from an older generation:

- writes no state and pushes no event;
- does not install its login, even when beanfun approved it, and logs a
  warning instead;
- on `Token Expired`, does not clear the newer attempt's pending QR.

`CancelQRLogin` is the back button: it ends the QR attempt and keeps the
existing logins. `Reset` also logs out every login.

## IP-lock cooldown

When beanfun answers with its IP-lock page at any step (session key, QR
init, poll, finalize, or a keep-alive ping), the launcher arms a 60-second
cooldown. The lock itself clears in 2–3 minutes. While the cooldown runs,
`StartQRLogin` returns the IP-lock error without sending any request:
refusing locally is pointless if the request still goes out.

- The IP-lock page is a redirect to a path containing `BlockIPMessage`
  that answers HTTP 200, so that path is the only signal. Tests:
  `TestIPBlockDetectedAtEveryEntryPoint`, `TestIsIPBlockedResponse`, and
  `TestBoundedRead_NormalBodyUnaffected`, which keeps a check that calls
  every response a lock from passing.
- Only `KindIPBlocked` arms it. Other failures (missing session key,
  login required, session expired, transport errors) do not, or every
  ordinary failure would lock the QR button.
- Arming only extends: a shorter cooldown never shortens a longer one
  that is already running.

## Keep-alive

Each login has its own heartbeat, `beanfun-keepalive:<login id>`, which
pings `echo_token.ashx` (see the protocol's § Keep-alive). After each
ping:

| Ping result | Next ping | Cooldown | Login |
|---|---|---|---|
| Logged in | 8 min | no | kept |
| Logged out | none, the loop ends | no | ended, `beanfun:session-ended` with reason `expired` |
| Any other error, such as HTTP 500 | 10 s | no | kept |
| IP lock | 10 min | armed | kept, since the lock clears on its own |

The 10-minute blocked interval must stay longer than the 60-second
cooldown, so a new QR login is possible once the cooldown ends instead of
every blocked ping pushing it out again. It must also stay longer than
the healthy and failure intervals, so a block always backs off.

A ping ends a login only if that login still uses the client the ping
came from. Scanning the same account again replaces its client, and a
ping still running on the old client must not log out the new one.
