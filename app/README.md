# Backlot — app

Phase 0 of the build plan: design foundation and app shell. See `../BUILD-PLAN.md`.

## Running it

```powershell
npm install
```

```powershell
npm run dev
```

| Script | What it does |
|---|---|
| `npm run dev` | Electron + Vite with HMR on the renderer |
| `npm run build` | Builds main, preload and renderer into `out/` |
| `npm run start` | Runs the built app (no dev server) |
| `npm run typecheck` | Typechecks main/preload and renderer separately |
| `npm run test` | Vitest, unit tests for main-process logic |
| `npm run pin:components` | Records the sha256 of every external download (see below) |
| `npm run package` | Builds, then produces an NSIS installer in `release/` |

## Pinning the external components — read before releasing

Backlot downloads FFmpeg, yt-dlp and an embedded Python runtime at first run,
then executes them with the user's privileges. TLS proves you reached the host;
it does not prove the file is the one that was reviewed. So every download is
verified against a pinned sha256 in `src/main/components/pins.json`.

The component list itself lives in `src/main/components/components.json`,
which both the app and the pin script read. Keep it that way — the script used
to scrape the specs out of `manifest.ts` with a regex, and the pattern strings
arrived double-escaped, so every `assetPattern` silently matched a literal
backslash and nothing resolved.

**gallery-dl is deliberately absent.** Pinterest and Dribbble downloading needs
it, and it no longer attaches a Windows binary to its GitHub releases, so there
is nothing to pin. It arrives in Phase 2 from a hash-pinned PyPI wheel
installed into the embedded Python — which is where the hash-pinned
requirements file for faster-whisper has to live anyway.

**A component with no valid pin is refused at install time.** That is
deliberate. A downloader that falls back to "HTTPS is probably fine" is
security theatre, and the failure mode is a trojaned `ffmpeg.exe` running
inside a client's studio. The app shows such components as unavailable with an
explanation rather than fetching them.

To pin, or to bump a version:

```bash
npm run pin:components          # all of them, ~130 MB
npm run pin:components -- ytdlp # just one
```

Then **review the diff** before committing. `pins.json` is the integrity
boundary for every executable the app fetches; a wrong pin makes verification
meaningless. Each entry records the exact URL the digest came from, and the
installer downloads that URL rather than rebuilding it from a template —
publishers rename release assets, and a reconstructed URL can point at a
different file than the one you reviewed.

`yt-dlp` is a special case: extractors rot within days of a platform changing
its player, so pinning it to an app release would leave downloads broken until
the next app release. The pin is a floor. Phase 2 adds a user-visible updater
that re-pins from the release feed.

## What is already real

- **Three themes.** Light, dark, system. Resolved in the main process before the window is created, so there is no flash on launch. Switch it in Settings or with `Ctrl+K` → "Theme".
- **No-flash bootstrap.** The preload sets `data-theme` before any page script runs, via the single `sendSync` channel in the app. It is done there rather than as an inline `<script>` because the production CSP is `script-src 'self'`.
- **Token system.** `src/renderer/src/styles/tokens.css` is the design-token file from the planning pack, bridged into Tailwind v4 by `@theme inline` so every utility follows the runtime theme.
- **Motion levels.** Full / Reduced / Off, defaulting from the OS `prefers-reduced-motion`. `useMotionAllowed()` is the gate every expensive visual must check before mounting.
- **Security baseline.** Context isolation on, `nodeIntegration` off, sandbox on, CSP as a response header, navigation and `window.open` blocked, all permissions denied by default.
- **Typed IPC.** One contract in `src/shared/ipc.ts`; the renderer only ever sees `window.api`.
- **Shell.** Frameless window with a custom title bar, collapsible sidebar, queue pill, command palette (`Ctrl+K`), keyboard shortcuts.
- **Library grid + card.** Final card anatomy and colour discipline, on placeholder data.
- **Empty states.** Four of the nine, with the CSS-3D Floating Card that Phase 10 swaps for the R3F scene.

## What is deliberately fake

- The Library grid renders 18 hard-coded items. Phase 4 replaces it with a virtualised TanStack Virtual grid over `v_library`.
- The queue pill always reads idle. Phase 2 wires it to the job table.
- Add / Record / New collection / New board are rendered **disabled rather than hidden**, so the shape of the finished app is visible from the start.
- Settings has Appearance and About only.

## Layout

```
src/
├─ main/            Electron main process
│  ├─ index.ts      app lifecycle, single-instance lock, CSP
│  ├─ window.ts     frameless window, navigation hardening
│  ├─ theme.ts      theme resolution (main is the source of truth)
│  ├─ settings.ts   atomic JSON preference store
│  └─ ipc.ts        every channel, one `handle` each
├─ preload/         the only bridge; exposes `window.api`
├─ shared/ipc.ts    the typed IPC contract
└─ renderer/src/
   ├─ styles/       tokens.css + the Tailwind v4 bridge
   ├─ lib/          store, appearance sync, command registry
   ├─ components/   ui/ primitives, shell/ chrome
   └─ views/        one per nav section
```

## Rules to keep

1. **Components never use raw colour values** — only the semantic utilities (`bg-surface`, `text-ink-2`, `border-line`). That is what makes three themes cheap.
2. **`var(--accent)` is never small text in light mode** — it is ~3.4:1 on cream. Use `text-ink-accent`.
3. **No `ipcRenderer` in the renderer.** Add a channel to `shared/ipc.ts` instead.
4. **Check `useMotionAllowed()` before mounting anything expensive.** Under reduced motion a 3D scene must not be created at all, not merely animated slower.
5. **One `@theme inline` entry per token.** If a utility does not exist, add the token — do not reach for an arbitrary value.

## Next: Phase 1

Data layer and first run. `../schema.sql` is migration 001 and drops in as-is. The migration runner must back up before every migration and refuse to open a database whose `user_version` is newer than the app knows.
