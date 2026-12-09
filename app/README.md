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
| `npm run package` | Builds, then produces an NSIS installer in `release/` |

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
