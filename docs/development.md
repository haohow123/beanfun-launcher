# Development on Windows

- `task dev` starts the dev build with `__COMPAT_LAYER=RunAsInvoker` (the `run:dev` task), so it runs without elevation even though the release manifest requires administrator. The variable is inherited by everything the dev exe starts, so the game also runs non-elevated; launching the game and credential auto-fill need elevation and do not work in a dev run.
- `task run` is unchanged and runs the production-style exe.
- Dev builds keep their WebView2 user data in `%APPDATA%\beanfun-launcher-dev`; see `docs/elevation.md`.
- `frontend/vite.config.js` sets `build.cssTarget: "esnext"`. With Vite's default target, the CSS minifier rewrites `light-dark()` into `var(--lightningcss-light, …)` fallbacks. A colour token such as `--text` is defined on `:root`, so that fallback resolves there, and a `scheme-dark` block over the hero banner inherits the light-theme colour instead of switching (dark text on the image in light mode). Native `light-dark()` resolves where the token is used. The target is the latest WebView2, so no fallback is needed. `frontend/src/css-build.test.ts` builds the CSS and fails if the rewrite comes back.
- The app icon is circular and has two sources. `build/appicon.png` is the full artwork, used at 48px and above. `build/appicon-small.png` is the same artwork cropped to leave out the text, so the leaf, rocket and mushroom fill about 78% of the circle, with the green background 30% darker, used at 16, 20, 24 and 32px (24px is the taskbar and the notifications at 100% scaling). At those sizes the text blurs, and the red leaf and the original green are close in brightness, so they merge; the darker green keeps the leaf and the rocket apart from the background.
- `build/darwin/icons.icns` is generated from `appicon.png` by `task common:generate:icons`.
- `build/windows/icon.ico` is assembled from both sources with Pillow, because `wails3 generate icons` takes one input. After changing either source, run in `build/`: `python -c "from PIL import Image; big=Image.open('appicon.png'); small=Image.open('appicon-small.png'); big.save('windows/icon.ico', sizes=[(n,n) for n in (16,20,24,32,48,64,128,256)], append_images=[small.resize((n,n),Image.LANCZOS) for n in (16,20,24,32)])"`. Then copy the 32px image out of the `.ico` for the title bar: `python -c "import struct; d=open('windows/icon.ico','rb').read(); e=next(6+i*16 for i in range(d[4]) if d[6+i*16]==32); n,o=struct.unpack_from('<II',d,e+8); open('../frontend/src/assets/app-icon-32.png','wb').write(d[o:o+n])"`. `frontend/src/app-icon.test.ts` checks the sizes in the `.ico` and that the title bar uses that image.
- The tasks that generate bindings, icons and the `.syso` file first check that `wails3 version` equals the Wails version in `go.mod` (`check:wails3:version` in `build/Taskfile.yml`) and stops when they differ. The icons and `frontend/bindings` are tracked, and a CLI from another Wails version rewrites the icons and drops `frontend/bindings/events/index.js`. Install the matching CLI with `go install github.com/wailsapp/wails/v3/cmd/wails3@<version in go.mod>`. `wails3 version` prints to stderr, so the check reads both streams.
- `frontend/bindings/` is written by `wails3 generate bindings`, including its comments and `eslint-disable` lines, which come from Wails's templates. Do not edit it: CI regenerates it and fails on any difference. `.gitattributes` marks it `linguist-generated`, so GitHub collapses it in pull requests.

## Frontend unit tests

`frontend/src/test/setup.ts` replaces the Wails bindings and runtime for every
Vitest file.

- It keeps the runtime's real `Create` helpers, because the generated models
  import them when they load.
- It stops the timer the runtime starts while loading. The timer only repeats a
  setup that is already done, and when it fired after a short test file had
  ended, the whole run failed with `window is not defined`.
- It waits up to 10 seconds for `findBy…` and `waitFor`, and
  `frontend/vitest.config.ts` gives each test 30 seconds. With the defaults
  (1 and 5 seconds) the first render of a test file was too slow when the PC
  was busy, for example while another session ran the same tests (#221). A
  passing test takes no longer; a `findBy…` that never matches takes 10
  seconds to say so.
- `frontend/src/css-build.test.ts` runs `vite build` with `--bypass-lock`.
  Vite 8 refuses a second build of the same folder and mode while one is
  running, so the test failed during `npm run test:screens` or a second
  `npm test` in the same folder. The lock guards the output folder, and the
  test builds into a temporary folder of its own.

## Releases

Pushing a `v*` tag runs `.github/workflows/release.yml`, which builds and
publishes one file, `beanfun-launcher.exe`. The tag goes into the build as
`main.version`, which names the log file.

- There is no installer. The exe needs nothing installed besides the WebView2
  Runtime, and an installer cannot save the UAC prompt.
- Without that runtime `main.go` shows a message box that says where to get it,
  and closes before a window is made. `diag.WebviewError` cannot do this: when a
  window fails to start, Wails v3.1.0 drops our error handler and exits, so the
  launcher would just not appear.
- The release is created without `--prerelease`: GitHub refuses a release that
  is both a prerelease and the latest, and the README links to
  `/releases/latest/download/`.
