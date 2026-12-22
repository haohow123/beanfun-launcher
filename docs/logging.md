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

`main.go` registers every service with `diag.ServiceOptions`, which sets
`BoundMethodError` as that service's `MarshalError`. Wails v3.1.0 calls
only the per-service `MarshalError` for an error a service method
returns; the application-level `Options.MarshalError` is stored and never
used, so setting it there logs nothing. `BoundMethodError` returns nil,
which leaves the JSON sent to the frontend as Wails' default: the error
text and its exported fields, a local path included when the error has
one. The UI shows its own wording for those errors (`lib/errors.ts`),
not that text.

`TestServiceOptions_WailsLogsAServiceMethodError` calls a failing method
through Wails' bindings and reads the log.
`TestServiceWithoutOptions_WailsDoesNotLog` fails when a Wails release
starts logging without the per-service option, which is the sign that the
two would log the same error twice.
`TestMainRegistersEveryServiceWithDiagOptions` reads `main.go` and fails
when a service is registered with `application.NewService`, or without
`diag.ServiceOptions`.

The login and launch services also log some errors themselves before
returning them, so one failure there can appear twice: once in the
service's own line and once as `bound method error`.

## Never written

| What | How it stays out |
| --- | --- |
| `SKey`, `WebToken`, cookies | `Session.String()` prints them as `***`. URLs go through `redactedURL`, which replaces the whole query with `?<redacted>`. Errors wrapping a URL lose its query through `redactURLError`, and `LoginError.Error()` scrubs credential parameters again when rendered, because a cause that `fmt.Errorf` already wrapped keeps the URL in its fixed text. |
| OTP, launch ticket, handoff blob | Logged as lengths only (`data_len`, `handoff_data_len`). |
| QR token / DeepLink | QR init errors carry the response's length and markers, not its text. |
| Server response text | Errors and log lines about a response carry only its byte count, or `describeBody`'s `len=<bytes> markers=<names>`, where the markers are fixed names (`session-expired`, `ip-blocked`), not text from the page. |
| Bytes from a malformed response | JSON errors give the offset, or the field and Go type that did not fit, never the offending character or number. Hex errors in OTP decryption say `invalid byte` or `odd length`. |
| Characters typed into the game | `PostMessageW` errors name the window and the message, never `wparam`. |

One exception: an OTP rejection keeps the server's message when it is
exactly `Query String Error` or `Invalid_Start_Ticket`, the two
rejections described in `beanfun-login-protocol.md`. Any other message
is logged as its length.

## Written on purpose

- **Account IDs** go through `MaskSID`, which keeps the last four
  characters, or none for an ID of four characters or fewer. That
  covers game accounts, the Beanfun account ID logged as
  `main_account_id` when a sign-in completes, and the `AccountID` in
  `Session.String()`.
  `TestSIDNeverLoggedRaw` scans the non-test source of `internal/beanfun`
  and `internal/launcher` for the `"sid"` log key and requires
  `MaskSID` around its value. It covers that key only: an account ID
  logged under another key is not caught, and a package that logs one
  has to be added to `sidGuardDirs`.
- **Local file paths and signer details**: the game executable, the
  WAV files you added, the settings file, the reminder scripts folder, and
  the game executable's signature check result.

## Errors from dependencies

Wails, go-webview2 and bound-method errors are logged after
`ScrubCredentials`. It removes only the values of `skey=`, `pkey=`,
`webtoken=`-style parameters, so the rest of those messages is
whatever the dependency wrote.

When go-webview2 reports a fatal error it calls `os.Exit(1)` right after
`diag.WebviewError` returns, so that record has to be on disk by then.
`TestRecordSurvivesExit` (`internal/diag/durability_test.go`) runs a
child process that logs and exits the same way, then reads the file.

## Tests that hold these rules

- Redaction helpers: `TestSession_String_RedactsSecrets`,
  `TestRedactedURL`, `TestScrubCredentialParams`, `TestMaskSID`,
  `TestErrHTTP_RedactsSessionKeyInURL`,
  `TestErrHTTP_RedactsWebTokenInWrappedURL`.
- Account IDs: `TestMainIDLoggedMaskedAndNotSentToFrontend`,
  `TestSIDNeverLoggedRaw`.
- Malformed responses: `TestErrJSON_LeavesResponseBytesOut`,
  `TestExtractLaunchHandoff_MalformedLeavesBytesOut`,
  `TestDESDecryptHex_ErrorLeavesBytesOut`.
- Response text: `TestInitQRLogin_FailureLeavesResponseOutOfError`,
  `TestPollQRLoginStatus_ServerMessageLeavesResponseOutOfError`,
  `TestHandoffMissDetail_NeverReproducesBody`,
  `TestOTPRejectReason_OnlyKnownMessagesVerbatim`.
- Typed characters: `TestPostMessage_ErrorLeavesTypedCharOut`, which
  runs only on Windows.
- Dependency errors: `TestBoundMethodError_LogsScrubbedAndKeepsDefaultMarshal`,
  `TestServiceOptions_WailsLogsAServiceMethodError`,
  `TestWebviewError_ScrubsCredentials`,
  `TestQRErrorState_ScrubsCredentials`.
