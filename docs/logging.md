# launcher.log

What the launcher writes to its log file, and what it must never write.
Anything that adds a log line or an error message follows this file; a
rule here that the code stops following is a bug.

## The file

- One file per release, `launcher-<version>.log`, in the user cache
  directory: `%LOCALAPPDATA%\beanfun-launcher\` on Windows,
  `~/Library/Caches/beanfun-launcher/` on macOS.
- Created as the desktop user, not the elevated process, with mode
  `0600`. Same-version runs append to it.
- Level `INFO`. The same lines go to stderr.
- No size bound: the file grows for the life of a release.
- Local only. Nothing uploads it.

Every returned error can end up in this file: the login and launch
services log the errors they handle, and every error a bound method
returns to the frontend is logged by `diag.BoundMethodError`.

## Never written

| What | How it stays out |
| --- | --- |
| `SKey`, `WebToken`, cookies | `Session.String()` prints them as `***`. URLs go through `redactedURL`, which replaces the whole query with `?<redacted>`. Errors wrapping a URL are scrubbed when rendered. |
| OTP, launch ticket, handoff blob | Logged as lengths only (`data_len`, `handoff_data_len`). |
| QR token / DeepLink | QR init errors carry the response's length and markers, not its text. |
| Server response text | Errors and log lines about a response carry only its byte count, or `describeBody`'s `len=<bytes> markers=<names>`, where the markers are fixed names (`session-expired`, `ip-blocked`), not text from the page. |
| Characters typed into the game | `PostMessageW` errors name the window and the message, never `wparam`. |

One exception: an OTP rejection keeps the server's message when it is
exactly `Query String Error` or `Invalid_Start_Ticket`, the two
rejections described in `beanfun-login-protocol.md`. Any other message
is logged as its length.

## Written on purpose

- **Game account IDs** go through `MaskSID`, which keeps the last four
  characters, or none for an ID of four characters or fewer.
- **The Beanfun account ID** is logged in full when a sign-in
  completes, as `main_account_id`, so a login can be traced to its
  account. See PRIVACY.md. #181 tracks whether to keep it.
- **Local file paths and signer details**: the game executable, the
  WAV files you added, the settings file, and the game executable's
  signature check result.

## Errors from dependencies

Wails, go-webview2 and bound-method errors are logged after
`ScrubCredentials`. It removes only the values of `skey=`, `pkey=`,
`webtoken=`-style parameters, so the rest of those messages is
whatever the dependency wrote.

## Tests that hold these rules

- Redaction helpers: `TestSession_String_RedactsSecrets`,
  `TestRedactedURL`, `TestScrubCredentialParams`, `TestMaskSID`,
  `TestErrHTTP_RedactsSessionKeyInURL`,
  `TestErrHTTP_RedactsWebTokenInWrappedURL`.
- Response text: `TestInitQRLogin_FailureLeavesResponseOutOfError`,
  `TestPollQRLoginStatus_ServerMessageLeavesResponseOutOfError`,
  `TestHandoffMissDetail_NeverReproducesBody`,
  `TestOTPRejectReason_OnlyKnownMessagesVerbatim`.
- Typed characters: `TestPostMessage_ErrorLeavesTypedCharOut`, which
  runs only on Windows.
- Dependency errors: `TestBoundMethodError_LogsScrubbedAndKeepsDefaultMarshal`,
  `TestWebviewError_ScrubsCredentials`,
  `TestQRErrorState_ScrubsCredentials`.
