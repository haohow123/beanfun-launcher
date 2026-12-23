# Error messages in the UI

A bound method that fails rejects its promise with the error's text.
Wails also attaches the JSON-marshalled error as the rejection's `cause`,
so a `LoginError` arrives with its numeric `Kind`, but nothing in
`frontend/src` reads it. The frontend reads only the text.

## How the frontend reads them

`friendlyError` in `frontend/src/lib/errors.ts` looks for each needle in
`FRIENDLY`, in table order, inside the message and shows that needle's
Traditional Chinese copy. A wrapped error carries every layer's text, so
the more specific needle sits earlier in the table and wins.

A message that matches no needle shows `UNKNOWN_ERROR`, one generic
sentence. The raw text is never shown in the UI. It goes to launcher.log
through the bound-method error logging described in
[logging.md](logging.md#errors-from-dependencies).

One needle also changes what the UI does, not just what it says:
`login required` makes the home page name the login that ended and
refresh the login list. The backend has already removed that login.

## Keeping both sides in step

Changing an error's text can silently break a needle, and nothing in the
type system notices. Two tests hold the contract:

- `TestFrontendErrorNeedles` checks that `ErrIPBlocked`,
  `ErrLoginRequired` and a refused redirect (`internal/beanfun`) and `errGameAlreadyRunning`
  (`internal/launcher`) still contain their needles.
- The vitest `每個對應的關鍵字都還出現在 Go 原始碼裡` in
  `frontend/src/lib/errors.test.ts` checks that every needle in
  `FRIENDLY` still appears in the non-test Go source.

When you change an error's text, search `frontend/src` for it first.

## Wrapping a cause

A constructor that wraps an underlying error keeps it as `Cause`. The
rendered message includes the cause's text, so a failure in the log can
be traced to its source, and `errors.Is` and `errors.As` reach it.
The cause is optional; without one the message is the constructor's
text alone. `TestErrOTPInit_SurfacesRootCause` holds both.

A cause built from server bytes is shaped first: see "Bytes from a
malformed response" in [logging.md](logging.md#never-written).
