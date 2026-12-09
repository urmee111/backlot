# Backlot — UI & Design Spec

**Companion to `BUILD-PLAN.md`.** Tokens live in `design-tokens.css`.

---

## Contents

1. [Design direction](#1-design-direction)
2. [Colour](#2-colour)
3. [Three themes](#3-three-themes)
4. [3D — where, why, and the rules](#4-3d)
5. [Stickers](#5-stickers)
6. [Motion system](#6-motion-system)
7. [Layout and navigation](#7-layout-and-navigation)
8. [Screen specs](#8-screen-specs)
9. [Empty states](#9-empty-states)
10. [Accessibility](#10-accessibility)
11. [Design QA checklist](#11-design-qa-checklist)

---

## 1. Design direction

### 1.1 The tension to resolve

The client wants two things that usually fight:

- **"A very cool interface with 3D animations and stickers"** — expressive, playful, memorable.
- **A tool for storing 10,000 reference videos** — dense, fast, quiet, usable for four hours straight.

A moodboard app that's exhausting to look at fails. A library tool with no personality is forgettable. The resolution is a **two-register system**:

> **Quiet in the work. Loud in the moments.**

| Register | Where | Character |
|---|---|---|
| **Work surfaces** | Library grid, detail view, filters, settings, frames | Near-monochrome warm neutrals. The media provides all the colour. Accent used only for state. No 3D. No ambient motion. Dense, calm, fast. |
| **Moments** | First run, empty states, board covers, analysis-complete, achievements, the Boards gallery | Full expression. 3D, stickers, spring motion, the display typeface, the full palette. |

This is the same logic as a cinema: the lobby is designed, the auditorium is black. Every "cool" decision below is checked against which register it's in.

### 1.2 Named direction: *Studio Table*

The reference image is a printed menu photographed on a warm surface — soft shadows, paper, blush and terracotta, generous curves. Translated to an interface: **a warm studio table where reference material is laid out**.

Concretely:
- Cards look like **physical prints**: slight warm shadow, 12–16px radius, hairline edge, never a flat rectangle on a flat background.
- Backgrounds are **warm paper**, never grey and never pure white. The whole neutral ramp is cocoa-biased.
- Shadows are **warm-tinted** (`rgb(87 64 57 / …)`), never neutral black. A neutral shadow on a cream surface reads as dirt.
- Edges are **soft and generous**. The reference's rounded arcs become the radius scale and the mask shapes used on covers.
- The display typeface (Fraunces) carries the script's warmth without being a script. Reserved for display sizes only — a script face on a 13px UI label is unreadable and amateurish.

### 1.3 What we take from each reference

| Source | Take | Leave |
|---|---|---|
| **Milanote** | Infinite canvas, columns, nested boards, mixed content types, calm paper aesthetic, web clipper | Its colour palette (cool grey/blue); its sparse density |
| **Spark** | Information architecture (Library/Frames/Favorites/Collections/Boards/Settings), the Add-Video modal pattern with URL/Upload/Record tabs, moodboard→deck export, TV mode | Its cloud model; subscription framing |
| **The menu image** | Entire colour world, card-as-print metaphor, radius language, arc masks, warm shadow | Literal script type in UI; literal food imagery |

### 1.4 Borrowed and worth building: TV Mode

Spark has it, the requirements don't. **TV Mode**: full screen, plays a collection or filter result on loop, muted, auto-advancing, with a minimal title overlay. Two hours of build, and it's the feature creatives put on a second monitor all day. Add it to Phase 7.

---

## 2. Colour

Full values in `design-tokens.css`. The reasoning:

### 2.1 Palette extraction

| Role | From the reference | Hex |
|---|---|---|
| Deep neutral / text | Cocoa of the menu type | `#3B2A25` |
| Warm paper | Menu card stock | `#FBF7F4` |
| Blush | Peach panel of the menu | `#EFC9BA` |
| Terracotta | "Dessert Cafe" script | `#C2705A` |
| Dusty mauve | Photographed backdrop | `#BFA09B` |

### 2.2 Three rules that keep it from going wrong

**1. The neutral ramp is warm, not grey.** Every "grey" in the app is a cocoa tint. Drop one true grey (`#808080`) into this palette and it reads as dead and dirty against the warm tones.

**2. Terracotta is state, not decoration.** `--accent` means *active, selected, in-progress, primary*. The instant it's also used for a decorative border, selection stops being legible. In the Library grid, the only accent-coloured pixels on screen should be the active filter chips and the current nav item.

**3. Accent fails contrast as body text in light mode.** `#C2705A` on cream is ~3.4:1 — fine for borders, icons and large text, **not** for 13px labels. That's what `--text-accent` (`#A8513B`, ~5.1:1) exists for. Enforce this in review: if a component uses `var(--accent)` for small text, it's a bug.

### 2.3 Colour and media coexisting

Thumbnails bring thousands of colours. Three mitigations:

- **Dominant-colour placeholders.** Extract the dominant colour at ingest, store it, use it as the card background before the image loads. The grid fades in as a soft colour field, not as grey boxes — a small thing that makes the app feel expensive.
- **Scrims, not solid bars.** Text over media uses the `--media-scrim-*` gradients. A solid bar over a thumbnail destroys the image.
- **Desaturated chrome.** Badges and overlays on cards use neutral glass, not accent. Accent on a card means *selected*, nothing else.

---

## 3. Three themes

### 3.1 Behaviour

Settings → Appearance → Theme: **Light · Dark · System**, as a 3-segment control with live preview thumbnails.

- Preference stored in `setting.theme` as `"light" | "dark" | "system"`.
- `system` resolves via `nativeTheme.shouldUseDarkColors`, and re-resolves on `nativeTheme.on('updated')`.
- Main broadcasts `theme:resolved` over IPC; the renderer sets `data-theme` on `<html>`.

### 3.2 No flash on launch

The common bug: the window shows light, then flips to dark 200 ms later.

```ts
// main — resolve BEFORE the window is created
const resolved = pref === 'system'
  ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
  : pref;

const win = new BrowserWindow({
  show: false,                                  // never show unpainted
  backgroundColor: resolved === 'dark' ? '#17100E' : '#FBF7F4',
  titleBarStyle: 'hidden',
  titleBarOverlay: false,
});
win.loadURL(`${base}#/?theme=${resolved}`);
win.once('ready-to-show', () => win.show());
```

And in `index.html`, **before** the React bundle, an inline script that reads the query param and sets `data-theme`. The attribute must exist before the first paint.

### 3.3 Dark mode is not an inversion

Four rules, all encoded in the token file:

1. **Warm espresso, not charcoal.** `#17100E`, not `#121212`. A neutral-dark version of this brand is a different, worse product.
2. **Accent lightens.** `#C2705A` → `#E08C70`. The light-mode accent is unreadable on dark.
3. **Depth from borders, not shadows.** Shadows are nearly invisible on dark surfaces. Elevation comes from a lighter surface plus a visible `--border-default`.
4. **Surfaces get lighter as they come forward.** `bg-app #17100E` → `surface #201715` → `surface-2 #2A1F1C`. Never a white overlay — it desaturates the warmth to grey.

### 3.4 Media in dark mode

Thumbnails are bright; a dark UI makes them glare. Reduce thumbnail brightness in dark mode by 6% (`filter: brightness(0.94)`), removed on hover and in the detail view. Subtle, and it meaningfully reduces eye strain during long sessions.

### 3.5 The transition

Theme switches animate colour only, for 220 ms. The `[data-theme-transition="1"]` class is added, the attribute flipped, and the class removed on `transitionend`. Transforms are excluded — animate them and every card on screen slides during a theme change.

---

## 4. 3D

### 4.1 The rules

1. **Never on a view that can hold more than 20 media items.** The Library grid and the Boards canvas are already GPU-bound by video decode. An R3F canvas there costs frames the user will feel.
2. **Never more than one `<Canvas>` mounted at a time.** Enforce with a single provider; mounting a second is a bug.
3. **Always unmount when off-screen.** `IntersectionObserver` → unmount, not just `frameloop="never"`. A parked WebGL context still holds VRAM.
4. **`frameloop="demand"` by default.** Render on interaction, not continuously. A continuously rendering idle scene is the difference between 1% and 18% CPU — which on a laptop means fan noise, which in a creative studio means the app gets uninstalled.
5. **Reduced motion and `data-motion="off"` skip the mount entirely.** Not "animate slower" — don't create the context at all. Ship a static render (a PNG from the same scene) as the fallback so the layout is identical.
6. **Capability gate.** Detect WebGL2 and the renderer string. Software renderers (SwiftShader, Microsoft Basic Render Driver) get the static fallback.
7. **Total 3D budget: under 40k triangles, under 6 MB of assets, in the whole app.**

### 4.2 The four placements

**① First-run wizard — "The Table"**
A slow-rotating isometric scene: a warm table surface with a few floating "cards" (planes with subtle thickness and rounded corners), drifting gently. As the user advances through setup steps, cards fly in and stack. On the final step they settle into a neat grid — visually promising what the app does.
*Why here:* the GPU is completely idle, the user is waiting on downloads anyway, and this is the single moment that sets the tone. Spend the effort here.
*Spec:* 8–12 planes, one soft-shadow plane, two lights from the `--r3f-*` tokens, `frameloop="always"` (acceptable — nothing else is running), unmounts when the wizard closes. ~900 triangles.

**② Empty states — "Floating Card"**
A single card, slowly rotating on Y with a slight X tilt, catching a warm rim light, casting a soft contact shadow. Per-section variation: Library shows a video card, Frames a photo print, Boards a small stack, Collections a folder.
*Spec:* one plane + one shadow plane. `frameloop="demand"` driven by a slow interval; pauses when the window blurs. Under 100 triangles. This is the workhorse — it appears in 9 places and costs almost nothing.

**③ Analysis complete — "The Reveal"**
When a batch finishes analysing, a toast expands into a small 3D card-flip: the card rotates 180° on Y and lands showing its new tags. One-shot, 1.1 s, then the canvas unmounts.
*Why:* this is the app's magic trick — the thing that happened while the user was away. Mark it.
*Note:* if the batch is over 20 items, show it once for the batch, not per item.

**④ Boards gallery — "The Shelf"**
Board covers on a shelf with CSS `perspective`, tilting toward the cursor on hover (`rotateY` ±8°, `rotateX` ±5°), with a specular sheen sweeping across.
*This one is CSS 3D, not WebGL.* No canvas, no Three.js, GPU-composited transforms only. It reads as 3D, costs nothing, and scales to 200 boards.

### 4.3 CSS 3D — the free tier

Most of the app's "3D feel" comes from here, and it's where to spend attention:

- **Card tilt on hover:** `perspective: 900px` on the container, `rotateX/rotateY` on the card from cursor offset, clamped to ±6°, spring-eased. Library cards get a half-strength version (±3°) — any more and a scrolling grid becomes seasick.
- **Depth on open:** detail view scales from the card's position with a shared-element transition (Motion's `layoutId`), while the grid behind recedes to `scale(0.97)` and blurs 4px.
- **Sticker lift:** stickers on a board sit on `translateZ(12px)` with a larger shadow than flat nodes, so they read as physically on top.
- **Stacked covers:** collection covers are 3 stacked planes at ±2° rotation with staggered shadows. One div each, zero JS.

### 4.4 Loading and fallback

```tsx
const Scene3D = lazy(() => import('./scenes/Scene3D'));

export function Moment3D({ scene, fallbackSrc }: Props) {
  const motionOk = useMotionAllowed();     // reads --motion-ok + prefers-reduced-motion
  const gpuOk    = useGpuCapable();        // WebGL2 + non-software renderer
  const visible  = useInView(ref, { rootMargin: '100px' });

  if (!motionOk || !gpuOk) return <img src={fallbackSrc} alt="" />;
  return (
    <div ref={ref}>
      {visible && (
        <Suspense fallback={<img src={fallbackSrc} alt="" />}>
          <Scene3D name={scene} />
        </Suspense>
      )}
    </div>
  );
}
```

Three.js is code-split and never enters the main bundle. The app must start fast on machines that will never render a single 3D frame.

---

## 5. Stickers

### 5.1 Three roles

| Role | Where | Interaction |
|---|---|---|
| **Decoration** | Board nodes the user places | Drag, resize, rotate, delete |
| **Identity** | Collection and board icons | Picked from a grid, tinted |
| **Status** | Analysis states, favourites, achievements | System-driven, not placeable |

### 5.2 Why Rive

One `.riv` holds all 24 stickers, one artboard each, each with a state machine exposing `hover` (bool), `press` (trigger) and `active` (bool). Total file ≈ 180 KB — the Lottie equivalent is ~1.4 MB. The runtime is MIT. And the audience is motion designers: a sticker set they can open and edit in Rive is a selling point, not a liability.

### 5.3 The starter pack (24)

Drawn in the palette, flat with one warm shadow, no outlines, 128×128 authoring:

*Creative:* clapperboard · film strip · camera · lens · colour wheel · palette knife · pen nib · layers
*Reactions:* star · heart · fire · eye · lightbulb · thumbs up · question mark · exclamation
*Organisation:* pin · bookmark · folder tab · label · paperclip · sticky corner
*Mood:* sun burst · crescent

Each with: a 1.4 s idle loop (micro drift or breathing), a hover state (scale 1.08, spring), and a press state (squash to 0.94 then spring back).

### 5.4 User stickers

From Phase 8: import PNG/SVG/GIF/`.riv` into `%LIBRARY_ROOT%\Stickers\`. Validate — max 2 MB, max 1024×1024, SVG sanitised through DOMPurify with `<script>`, `<foreignObject>` and external references stripped. **An unsanitised user SVG rendered in the renderer is script execution with IPC access.**

### 5.5 Restraint

Stickers are available on boards; they are **not** scattered through the UI. No sticker in the Library grid, the filter bar, settings or dialogs. The one systematic exception is the collection/board icon picker, where a sticker replaces a generic folder glyph. Stickers everywhere is what makes a tool feel like a toy.

---

## 6. Motion system

### 6.1 Durations

From the token file: `instant 80ms` (hover, press) · `fast 140ms` (tooltips, chips) · `normal 220ms` (panels, dropdowns, theme) · `slow 380ms` (view transitions, sheets) · `slower 620ms` (3D moments only).

**Nothing in a work surface exceeds 220 ms.** A 400 ms panel is delightful the first time and infuriating the two-hundredth.

### 6.2 Easing

| Token | Curve | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(.22,1,.36,1)` | Default. Anything entering or settling. |
| `--ease-in-out` | `cubic-bezier(.65,0,.35,1)` | Things that move and stop in place. |
| `--ease-spring` | `cubic-bezier(.34,1.56,.64,1)` | Stickers, sticker-adjacent pops, favourite toggle. **Never on anything over 120px.** |
| `--ease-brand` | `cubic-bezier(.32,.72,0,1)` | Sheets, inspector, sidebar. The signature feel. |

### 6.3 Named transitions

| Name | Where | Spec |
|---|---|---|
| **Grid stagger** | Library load | Cards fade+rise 8px, 18 ms stagger, **first 12 only** — never stagger 500 cards |
| **Card lift** | Grid hover | `translateY(-3px)`, shadow sm→lg, tilt ±3°, 140 ms |
| **Shared open** | Card → detail | Motion `layoutId`, 380 ms `--ease-brand`; grid behind → `scale(.97)` + `blur(4px)` |
| **Sheet in** | Inspector, Add dialog | Slide from right, 280 ms `--ease-brand`, scrim fades 180 ms |
| **Chip pop** | Filter chip added | `scale(.8→1)`, 180 ms `--ease-spring` |
| **Tag land** | Auto-tag arrives | Chip drops 6px with a 1-frame bounce, 220 ms; accent flash on the card border |
| **Progress ring** | Analysis | Continuous rotation at 1.2 s/turn; on completion, snaps to full and pulses once |
| **Node drop** | Board | 1.04 scale overshoot, 200 ms `--ease-spring`; drop shadow settles over 160 ms |
| **Column insert** | Board column | Siblings shift with `FLIP`, 180 ms; a 2px accent indicator line marks the slot |
| **Toast** | Global | Rise 16px + fade, 220 ms; stack max 3, then collapse to "+N more" |
| **Theme swap** | Appearance | Colour-only, 220 ms, transforms excluded |

### 6.4 Motion that must not exist

- No ambient looping animation on a work surface. The only moving thing in the Library grid is an active progress ring and the hovered card's video preview.
- No parallax scrolling anywhere.
- No animated page transitions between main nav sections. They're instant. The user switches sections hundreds of times a day.
- No spring on anything carrying text that could be mid-read.

### 6.5 Three levels

Settings → Appearance → Animations: **Full · Reduced · Off**.

- **Full** — everything above.
- **Reduced** — durations ×0.5, no 3D, no springs, no stagger, no hover video previews.
- **Off** — all transitions at 0.001 ms, static fallbacks everywhere.

The OS `prefers-reduced-motion` sets the default to Reduced on first run; the user can override either way.

---

## 7. Layout and navigation

### 7.1 Shell

```
┌────────────────────────────────────────────────────────────────┐
│ ◆ Backlot      [⌘K search]          — □ ×          │ 52px
├──────────┬─────────────────────────────────────────────────────┤
│          │ Library                      [grid][list] [density] │
│ Library  ├─────────────────────────────────────────────────────┤
│ Frames   │ Source▾ Type▾ Tags▾ Brand▾ Date▾ More▾   [chips]    │ 48px
│ Favorites├─────────────────────────────────────────────────────┤
│ Collect. │                                                     │
│  ├ Brand │        virtualised content area                     │
│  └ Refs  │                                                     │
│ Boards   │                                                     │
│ ─────    │                                                     │
│ Settings │                                                     │
│          ├─────────────────────────────────────────────────────┤
│ [queue 3]│ 1,284 items · 240 GB                                │ 28px
└──────────┴─────────────────────────────────────────────────────┘
  248px
```

Nav order deliberately matches Spark's (Library / Frames / Favorites / Collections / Boards / Settings) — it's a sensible IA and the target audience may have seen it.

### 7.2 Sidebar

- 248px, collapsible to 64px (icons + tooltips), state persisted. `Ctrl+\` toggles.
- Collections nest as a disclosure tree, drag to reorder and re-parent, with a drop indicator.
- Bottom: the **queue pill** — live count, click opens the queue drawer, a ring shows aggregate progress. This is the app's heartbeat; it should always be visible.
- Drag any item onto a collection in the sidebar to file it.

### 7.3 Command palette (`Ctrl+K`)

Not a nicety — it's the fastest path for a power user and it's cheap. Searches items, collections, boards, tags, brands, and commands. Fuzzy-matched, grouped, arrow-navigable. Each phase registers its own commands into one registry.

### 7.4 Keyboard map

| Key | Action |
|---|---|
| `Ctrl+K` | Command palette |
| `Ctrl+F` | Focus search |
| `Ctrl+V` | Add from clipboard (anywhere) |
| `Ctrl+N` | New collection · `Ctrl+Shift+N` new board |
| `Ctrl+\` | Toggle sidebar · `Ctrl+I` toggle inspector |
| `1`–`6` | Jump to nav sections |
| `Space` | Quick-look the selected item |
| `Enter` | Open · `Esc` close/deselect |
| `←↑→↓` | Grid navigation · `Shift` extends · `Ctrl+A` all |
| `F` | Favourite · `T` tag · `Del` move to trash |
| `G` then `L/F/C/B` | Go to Library/Frames/Collections/Boards |
| **In player** | `,`/`.` frame step · `J/K/L` shuttle · `I`/`O` in/out · `M` mute |
| **On board** | `Space`+drag pan · `Ctrl`+wheel zoom · `Ctrl+0` fit · `Ctrl+D` duplicate |

### 7.5 Density

Three grid densities (Comfortable 280px / Default 216px / Compact 164px), persisted per section. Compact is what a user with 20,000 items will live in; make sure the card still works at 164px (duration badge and source badge only, no title).

---

## 8. Screen specs

### 8.1 Library grid

**Card anatomy** (default 216px):
```
┌──────────────────────┐  ← radius-md, shadow-sm, hairline border
│                      │     bg = dominant_color until loaded
│    thumbnail 16:9    │     hover → animated poster, muted, 3s loop
│                      │
│ [IG]          [0:34] │  ← glass badges on scrim, bottom corners
├──────────────────────┤
│ Title, two lines max │  ← text-sm, --text-primary
│ Nike · 3 days ago    │  ← text-xs, --text-secondary
└──────────────────────┘
   ◐ ← analysis ring, top-right, only while running
   ♥ ← favourite, top-left, only when set or hovered
   ☐ ← checkbox, top-left on hover or in select mode
```

- Hover: lift 3px, shadow sm→lg, tilt ±3°, poster plays after a 220 ms dwell (not instantly — instant playback on a scrolling grid is chaos).
- Selected: 2px `--accent` ring, `--accent-soft` background tint.
- Failed: dimmed, error glyph, click shows the reason and a Retry.
- Missing file: dashed border, "Locate" action.

**Masonry vs uniform.** Offer both; default to uniform 16:9 crop. Masonry is prettier for mixed aspect ratios but makes virtualisation materially harder (variable heights need measurement) — budget an extra 3 days if the client wants it as the default.

### 8.2 Filter bar

Dropdowns for Source, Type, Tags, Brand, Date, and a More menu (Duration, Resolution, Has transcript, Analysis state, Added by). Active filters render as removable chips below. A "Save as Collection" button appears once any filter is active. State is serialised into the route.

Tag filter supports AND/OR with a visible toggle — not a hidden power feature, because "motion graphics AND Nike" is the actual daily query.

### 8.3 Detail view

Opens as a full-view shared-element transition from the card, not a modal. `Esc` or the back arrow returns, animating back to the card's position.

```
┌───────────────────────────────────┬──────────────────────┐
│                                   │ Info│Transcript│...  │
│         video player              ├──────────────────────┤
│                                   │ Title       [edit]   │
│                                   │ Nike · @author       │
├───────────────────────────────────┤ Instagram · 12 Nov   │
│ ▶ ──●────────────── 0:12 / 0:34   │ 1080×1920 · 30fps    │
│ [scene filmstrip ▮▮▮▮▮▮▮▮▮▮]      │                      │
├───────────────────────────────────┤ Tags                 │
│ [GIF] [Frame] [All scenes] [⋯]    │ [motion graphics ×]  │
└───────────────────────────────────┤ [advert ×] [+ add]   │
                                    │ ⊕ suggested: 3D ✓ ✗  │
                                    ├──────────────────────┤
                                    │ 🔗 Original post ↗   │
                                    └──────────────────────┘
```

Suggested tags render differently from accepted ones (dashed border, ✓/✗ actions). Accepting writes a `user` row; rejecting writes a tombstone. **This distinction is the entire "AI never damages the library" principle made visible** — if the user can't see which tags are theirs, they won't trust any of them.

### 8.4 Export GIF dialog

Timeline with draggable in/out handles over a thumbnail strip. Duration, FPS (8/12/15/24), width (240/360/480/640/original), dither (none/bayer/floyd-steinberg), loop. **Live estimated file size**, recalculated on change, with a warning above 25 MB. Preview plays the actual trimmed range on loop. Export shows progress with cancel, then a success toast with "Open folder" and "Copy to clipboard".

### 8.5 Boards

```
┌─────────┬───────────────────────────────────────┬─────────┐
│ Library │   ┌─ Column: Colour ─┐   ╔═ note ═╗  │ ✨ AI   │
│ panel   │   │ ┌────┐  ┌────┐   │   ║ voice  ║  │ helper  │
│ (slide  │   │ │ img│  │ vid│   │   ║ over   ║  │         │
│  over)  │   │ └────┘  └────┘   │   ╚════════╝  │         │
│         │   │ ┌────┐           │      ★ sticker│         │
│ [drag]  │   │ │ img│           │               │         │
│         │   └──────────────────┘   ┌─ Board ─┐ │         │
│         │                          │ Type ▸  │ │         │
├─────────┤                          └─────────┘ │         │
│[+][T][☑][🔗][★][⬚]  ─── toolbar ───  [fit][%]  │         │
└─────────┴───────────────────────────────────────┴─────────┘
```

- Toolbar: add media, text, to-do, link, sticker, column, divider, nested board.
- A board node opens the child board with a breadcrumb trail back.
- Right-click a media node: Open in Library · Replace · **Remove from board** · **Delete from library**. Those last two are visually separated with a divider, the destructive one in `--danger`, and the first time the user picks "Delete from library" it confirms with an explanation. Conflating these two is the single most damaging possible UX mistake in this app.
- Paste a URL on canvas → a placeholder card appears at the cursor with a progress ring, fills in when the download completes.
- Export bar: select nodes → "Export moodboard" → layout picker (Editorial / Grid / Shuffle) → PPTX / PDF / PNG.

### 8.6 Add Content dialog

Three tabs, borrowed from Spark because the pattern is right: **From URL · Upload · Record**.

- *URL:* multiline textarea (paste many at once), live per-line validation with a source icon, a count, and an "Add 12 items" button.
- *Upload:* drop zone plus a file picker, with a file-type summary before committing.
- *Record:* screen / window / area picker, audio source (system / mic / both / none), show-cursor toggle, countdown, and a floating stop control. Presented as a normal way to add things, not as an error recovery path.

### 8.7 Settings

Sections: Appearance (theme, motion, density, accent intensity) · Library (location, folder structure, naming) · Downloads (quality, concurrency, cookies, binary updates) · Analysis (model tiers, what runs automatically, pause rules) · AI Helper (Ollama, model, scope) · Extension (pairing, port) · Storage (usage breakdown by source, cache clear, backups) · Privacy (telemetry, network activity list) · Advanced (logs, diagnostics, DB tools) · About.

The Storage screen should show a real breakdown — a horizontal stacked bar by source, with cache and derived files separated so the user can see what's safe to delete. Users with 500 GB libraries will look at this often.

---

## 9. Empty states

Nine of them, each with the Floating Card 3D moment, a display-type headline, one line of body, and one primary action. Never a shrug.

| Section | Headline | Action |
|---|---|---|
| Library (first run) | "Nothing saved yet" | Paste a link · Record something |
| Library (filtered) | "No matches" | Clear filters |
| Search | "Nothing for *'query'*" | Search transcripts instead · Clear |
| Frames | "No frames yet" | Open a video and grab one |
| Favorites | "Nothing starred" | — (explain `F`) |
| Collections | "No collections" | New collection · Save a filter |
| Boards | "No boards" | New board · Start from a template |
| Board (new) | "An empty table" | Toolbar hint + drag-from-library hint |
| Trash | "Trash is empty" | — |

---

## 10. Accessibility

- **Contrast:** every text/background pair in both themes meets WCAG AA (4.5:1 body, 3:1 large). Automated check in CI over the token matrix.
- **Keyboard:** every action reachable. Focus visible everywhere via `:focus-visible`. Dialogs trap focus and restore it on close. Grid is arrow-navigable with roving tabindex.
- **Screen readers:** icon-only buttons carry `aria-label`. The grid is a `listbox` with `option` children. Live regions announce job completion and toasts.
- **Motion:** `prefers-reduced-motion` honoured at the OS level and overridable in-app. 3D never mounts under reduced motion.
- **Scaling:** correct at 100/125/150/175% Windows display scaling. Use `rem` throughout; never fixed pixel heights on text containers.
- **Colour independence:** no state is communicated by colour alone — selection has a ring *and* a checkbox; errors have an icon *and* text; suggested tags have a dashed border *and* different actions.

---

## 11. Design QA checklist

Run before each milestone demo.

**Themes** — every screen in light, dark, and system (toggled live while open) · no flash on launch · no layout shift on switch · media readable in both · focus rings visible in both · disabled states distinguishable in both.

**Motion** — nothing on a work surface over 220 ms · reduced motion kills 3D and springs · motion Off leaves nothing moving · no ambient loop in the Library grid · hover previews respect the 220 ms dwell.

**3D** — only one canvas mounted · unmounts off-screen · static fallback on software renderers and under reduced motion · Three.js absent from the main bundle · total assets under 6 MB.

**Density** — all three densities usable · compact card legible at 164px · 50k-item scroll at 60 fps · sidebar collapse doesn't reflow the grid.

**Scaling** — 125% and 150% checked on every screen · no clipped text · no overlapping controls.

**Colour discipline** — accent used only for state · no true grey anywhere · shadows warm-tinted · thumbnails never behind a solid bar.

**Destructive actions** — "Remove from board" and "Delete from library" visually separated · every permanent delete confirms with a count · AI helper actions always preview first.
