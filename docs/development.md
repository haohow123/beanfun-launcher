# Development on Windows

- `task dev` starts the dev build with `__COMPAT_LAYER=RunAsInvoker` (the `run:dev` task), so it runs without elevation even though the release manifest requires administrator. The variable is inherited by everything the dev exe starts, so the game also runs non-elevated; launching the game and credential auto-fill need elevation and do not work in a dev run.
- `task run` is unchanged and runs the production-style exe.
- Dev builds keep their WebView2 user data in `%APPDATA%\beanfun-launcher-dev`; see `docs/elevation.md`.
- `build/appicon.png` is the icon source. `build/windows/icon.ico` and `build/darwin/icons.icns` are generated from it with `cd build && wails3 generate icons -input appicon.png -macfilename darwin/icons.icns -windowsfilename windows/icon.ico`.
