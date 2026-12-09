# Backlot

Planning pack plus the Phase 0 scaffold.

| Folder | What it is |
|---|---|
| **[app/](app/README.md)** | The Electron + React application. Phase 0 is built: three themes, token system, app shell, component library. `cd app && npm install && npm run dev` |
| *(this folder)* | The planning documents below |

## Planning pack

| File | What it is | Read it when |
|---|---|---|
| **[BUILD-PLAN.md](BUILD-PLAN.md)** | Decisions, architecture, 11 phases, timeline, legal, acceptance criteria | First. Start here. |
| **[UI-DESIGN-SPEC.md](UI-DESIGN-SPEC.md)** | Design direction, colour, 3 themes, 3D placements, stickers, motion, every screen | Before designing or building any UI |
| **[EDGE-CASES.md](EDGE-CASES.md)** | 150 failure modes with required handling, by area and priority | Before closing each phase; turn rows into tests |
| **[design-tokens.css](design-tokens.css)** | Production token file — light + dark, motion, elevation, 3D lighting | Drop into the repo in Phase 0 |
| **[schema.sql](schema.sql)** | Production SQLite migration 001 — 18 tables, FTS5, job queue | Drop into the repo in Phase 1 |

---

## The short version

**What's being built.** A Windows desktop app (Electron) plus a Chrome extension that downloads inspiration from Instagram, Pinterest, YouTube, Dribbble and Vimeo to the user's own disk, transcribes and auto-tags it locally, and lets them search it, export frames and GIFs, and build mood boards. Nothing leaves the machine.

**Three findings that shaped the plan:**

1. **get-spark.io already ships this**, almost feature for feature, as a £16–23/month cloud SaaS. The scope is validated; the differentiator has to be *local-first* and deliberate. Two of its features are worth stealing and aren't in the requirements: a built-in **screen recorder** (a better answer to login-gated Instagram than cookies) and **moodboard → PowerPoint export** (turns the app from a stash into a pitch tool).

2. **The Chrome extension moved from Phase 7 to Phase 3.** It's the only reliable way to capture Instagram, and Web Store review is calendar time you can't compress.

3. **"AI must never damage the library" needed mechanising.** It's now enforced in the schema (AI and user values in separate columns and rows), with rejection tombstones so a dismissed suggestion never returns, and a preview-confirm-undo transaction for every AI action.

**Stack:** Electron + React 19 + TypeScript + Tailwind v4 · SQLite (better-sqlite3, WAL, FTS5) · Python sidecar over stdio JSON-RPC · yt-dlp, gallery-dl, FFmpeg · faster-whisper, PySceneDetect, OpenCLIP, PaddleOCR, Ollama · Motion + React Three Fiber (scoped) + Rive · custom board canvas.

**Timeline:** ~30 weeks of build. 4 months with a senior + mid developer + half-time designer; 7–8 months solo. Ten demoable client milestones.

**Design:** *Studio Table* — warm cream, blush, terracotta and cocoa from the reference image. Two registers: **quiet in the work** (library, search, settings — near-monochrome, the media supplies the colour, no 3D) and **loud in the moments** (first run, empty states, board covers, analysis-complete — full 3D, stickers, spring motion). Three themes: light, dark, system.

---

## Do these five things first

1. **Buy the code-signing certificate** (week 2). EV, in the client's business name. Issuance takes 1–3 weeks and an unsigned installer hits the SmartScreen wall. This is the most common cause of a last-week launch slip.
2. **Get the five answers** in BUILD-PLAN §14 — especially target GPU and whether Bengali transcription is real, which together decide the whole analysis phase.
3. **Build Phase 0 before any feature.** Tokens and the component library in all three themes first; retrofitting themes later costs weeks.
4. **Build the 30-file test corpus** in Phase 2 (EDGE-CASES, end). Every later phase reuses it.
5. **Read "The ten that sink projects"** at the end of EDGE-CASES.md. All ten are cheap now and expensive later.

---

## Open questions for the client

| # | Question | Needed by |
|---|---|---|
| 1 | Target machine specs — NVIDIA GPU? How much RAM? | Week 12 |
| 2 | Is Bengali transcription real or nice-to-have? (If real, it mandates a 6 GB+ GPU.) | Week 12 |
| 3 | Who buys the code-signing cert, in whose business name? | **Week 2** |
| 4 | Does the client accept the terms-of-service position in BUILD-PLAN §9.3? Needs a recorded decision. | Week 6 |
| 5 | Deck export — PowerPoint only, or Google Slides and Canva too? | Week 24 |
