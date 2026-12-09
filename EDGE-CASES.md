# Backlot — Edge Case Register

**Companion to `BUILD-PLAN.md`.** 150 cases. Each is a test case, not a note.

**Priority:** **P1** = data loss, crash, or the feature is unusable. Must handle before the phase ships. **P2** = visible breakage with a workaround. **P3** = polish.

**How to use this:** each row becomes a test or a tracked ticket. The "Required handling" column is the acceptance criterion. Rows marked 🔴 are the ones that sink projects — they are cheap to handle now and expensive to retrofit.

---

## A. Installation, first run, environment

| # | Case | P | Required handling |
|---|---|---|---|
| A1 | 🔴 Unsigned installer triggers SmartScreen | P1 | EV code-signing cert, purchased in Phase 1. See BUILD-PLAN §11. |
| A2 | 🔴 Antivirus quarantines `yt-dlp.exe` | P1 | Sign own binaries; submit FP reports to Defender/Avast/Norton; detect missing binary at launch and show a documented fix; FAQ entry |
| A3 | No internet during first-run component download | P1 | Resumable download; "Continue offline" path with features disabled and a visible banner; retry from Settings |
| A4 | Component download corrupted | P1 | SHA-256 checksum every artefact; on mismatch delete and retry ×2, then report |
| A5 | User picks a library location with no write permission | P1 | Probe with a test write before accepting; clear error naming the folder |
| A6 | 🔴 Library location inside OneDrive / Dropbox / Google Drive | P1 | **Detect and warn strongly.** Cloud sync turns media into on-demand placeholders, breaks FFmpeg, and will sync 500 GB to the user's cloud quota. Offer a non-synced default. Allow override with an explicit acknowledgement. |
| A7 | Library on an external drive, drive absent at launch | P1 | Detect at startup; "Library unavailable" screen with Retry and Choose another; never create a fresh empty DB at that path |
| A8 | Library on a network share (UNC path) | P2 | Allow, warn about performance; disable WAL (unsafe over SMB) and use `journal_mode=DELETE` there |
| A9 | Path contains non-ASCII (Bengali, emoji) | P1 | UTF-8 throughout; test fixtures include a Bengali folder name |
| A10 | Second instance launched | P1 | `requestSingleInstanceLock()`; focus the existing window and forward any URL argument to it |
| A11 | Two installs pointed at one library folder | P1 | Per-library lock file with PID and timestamp; second instance opens read-only with a banner |
| A12 | Disk full during setup | P1 | Pre-flight free-space check (need 5 GB); abort cleanly, no partial state |
| A13 | Windows 10 vs 11 | P2 | Support Windows 10 1909+; test title bar and acrylic on both |
| A14 | ARM64 Windows | P3 | Out of scope v1; detect and refuse with a clear message rather than crashing |
| A15 | User moves the library folder manually | P2 | Startup validates the path; if missing, offer Locate; relative paths mean everything then works |
| A16 | 125% / 150% / 175% display scaling | P2 | Checked on every screen in design QA |
| A17 | Multiple monitors with different DPI | P2 | Handle `display-metrics-changed`; re-evaluate thumbnail resolution |
| A18 | Uninstall | P1 | Offer to keep the library folder; **default to keeping it**; never silently delete user media |
| A19 | Downgrade: older app opens a newer DB | P1 | Refuse to open if `user_version` > known; explain and link to the newer version |
| A20 | Windows sleeps mid-job | P2 | Handle `powerMonitor` suspend/resume; pause lanes on suspend, reclaim expired leases on resume |

---

## B. Downloading

| # | Case | P | Required handling |
|---|---|---|---|
| B1 | 🔴 Instagram requires login | P1 | Detect `auth_required`; offer cookie import **and** "Record it instead"; never retry blindly |
| B2 | 🔴 yt-dlp breaks after a platform change | P1 | Weekly auto-update of yt-dlp independent of app releases; keep the previous version for rollback; a clear "this source needs an update" state |
| B3 | Instagram carousel (multi-image post) | P1 | Expand to one parent + N children via `item_relation`; grid shows the parent with a stack badge |
| B4 | Playlist or channel URL pasted | P1 | Never download silently. Confirmation sheet with the item count, a cap (default 50), and select-all/none |
| B5 | Pinterest board URL vs single pin | P1 | Same confirmation sheet as B4 |
| B6 | Live stream or premiere URL | P2 | Detect and refuse with "this is live" — do not start an unbounded download |
| B7 | DRM-protected content (Netflix, Disney+) | P1 | Detect and refuse explicitly. Never attempt. |
| B8 | Age-restricted YouTube | P2 | `auth_required` path; cookies may resolve it |
| B9 | Members-only / paid content | P2 | Same as B8 |
| B10 | Region-locked content | P2 | Surface the real reason, don't report a generic failure |
| B11 | Password-protected Vimeo | P2 | Prompt for the password, pass through to yt-dlp, don't store it |
| B12 | Private or deleted URL | P1 | `error_code='not_found'`, no retry, item kept with the URL so the user has a record |
| B13 | 🔴 HTTP 429 rate limit | P1 | Pause the whole `net` lane **for that source** for 15 min. Do not retry the single job — that's what escalates to an IP ban. |
| B14 | Network drops mid-download | P1 | yt-dlp `--continue`; resume on reconnect; `.part` files cleaned on abandon |
| B15 | Download produces a 0-byte file | P1 | Validate size and probe before marking ready; treat as failed |
| B16 | 🔴 Disk fills mid-download | P1 | Check free space before each job; pause **all** lanes at <2 GB; modal; resume on user action |
| B17 | Same URL pasted twice | P1 | Canonical URL dedupe; surface the existing item with a "already saved" toast |
| B18 | Same video from two platforms | P2 | Post-download BLAKE3 hash dedupe; one file, two item rows, marked as variants |
| B19 | URL with tracking params (`igshid`, `utm_*`, `si`) | P1 | Canonicalisation strips them before the dedupe check |
| B20 | Shortened URL (`youtu.be`, `bit.ly`) | P2 | Resolve redirects before canonicalising |
| B21 | 40 links pasted at once | P1 | All queue; `net` concurrency caps at 3; the UI stays responsive |
| B22 | Paste of mixed valid/invalid lines | P2 | Per-line validation in the dialog; invalid lines flagged, valid ones still queue |
| B23 | Non-URL text pasted | P3 | Ignore silently unless the Add dialog is open |
| B24 | Very long video (3+ hours) | P1 | Warn before download with the size estimate; warn again before transcription with a time estimate |
| B25 | 4K 60fps very large file | P2 | Honour the quality cap setting; warn above 2 GB |
| B26 | Title is empty | P1 | Fall back to the platform id, then the uuid |
| B27 | 🔴 Title has `< > : " / \ \| ? *` | P1 | Full sanitiser (BUILD-PLAN §4.4) |
| B28 | Title is a Windows reserved name (`CON`, `NUL`, `COM1`) | P1 | Reserved-stem check in the sanitiser |
| B29 | Title ends with a dot or space | P1 | Stripped — Windows silently drops them and the DB path then won't match disk |
| B30 | 🔴 Title 500 characters long | P1 | Truncate at 80 **graphemes**, not bytes or UTF-16 units — naive truncation splits emoji and Bengali conjuncts |
| B31 | Title is emoji-only | P2 | Survives sanitisation; uuid suffix guarantees a usable filename |
| B32 | Title is RTL (Arabic, Hebrew) | P2 | Store as-is; render with `dir="auto"`; strip bidi control characters from filenames |
| B33 | Two items with identical titles | P1 | uuid suffix makes collisions impossible; `(2)` numbering is belt-and-braces |
| B34 | 🔴 Total path exceeds 260 chars | P1 | Long-path manifest **and** an 80-char title cap and year/month sharding. Third-party tools the user drags files into still break past 260. |
| B35 | Platform returns no metadata | P2 | All metadata fields nullable; item still usable |
| B36 | Published date missing or unparseable | P2 | Null; fall back to `added_at` for sorting |
| B37 | Direct media URL (`.mp4`, `.jpg`) | P2 | `DirectAdapter` handles it; filed under "Other" |
| B38 | URL is a webpage with no media | P2 | Clear "nothing to download here" message, suggest the recorder |
| B39 | Dribbble shot is actually a video | P2 | Probe the file, don't trust the extension |
| B40 | Animated GIF | P2 | `kind='gif'`; plays in the grid; GIF export from it is a trim, not a re-encode |
| B41 | Image-only Instagram post | P2 | `kind='image'`; analysis skips transcription and scenes |
| B42 | Audio-only source | P2 | `kind='audio'`; transcription runs, scenes skipped, waveform as the thumbnail |
| B43 | Proxy or corporate firewall | P2 | Honour system proxy settings; expose a manual proxy field in Settings |
| B44 | VPN changes region mid-queue | P3 | Jobs fail normally and retry |
| B45 | Cookie import fails (browser running, DB locked) | P2 | Explain that Chrome must be closed; offer alternatives |
| B46 | Cookie import gets the account flagged | P2 | Warn before enabling, in plain language. Default off. |
| B47 | User cancels mid-download | P1 | Kill the child process, delete partials, remove the item row |
| B48 | App quits with jobs in flight | P1 | Graceful shutdown: SIGTERM children, leave jobs `leased`; reclaim on next start |

---

## C. Screen recorder

| # | Case | P | Required handling |
|---|---|---|---|
| C1 | No audio devices present | P2 | Audio options disabled with an explanation; video-only still works |
| C2 | System audio capture unavailable | P2 | Windows supports loopback via `desktopCapturer`; fall back to mic-only with a notice |
| C3 | Recording for 2 hours | P2 | Chunked writes to disk, not an in-memory buffer; show elapsed time and file size |
| C4 | Disk fills during recording | P1 | Monitor free space; auto-stop at 1 GB remaining and keep what was captured |
| C5 | Screen resolution changes mid-recording | P2 | Stop cleanly rather than produce a corrupt file |
| C6 | User selects a window that then closes | P2 | Stop and keep the partial recording |
| C7 | App crashes mid-recording | P1 | Chunked writes mean the partial file is playable; recover it on next launch |
| C8 | DRM-protected window (Netflix in a browser) shows black | P3 | Expected OS behaviour; note it in the FAQ |

---

## D. Database and storage

| # | Case | P | Required handling |
|---|---|---|---|
| D1 | 🔴 DB corruption | P1 | `PRAGMA integrity_check` on startup; on failure, offer restore from the newest of 7 nightly backups |
| D2 | 🔴 Migration fails halfway | P1 | Back up before every migration; migrations run in a transaction; on failure restore the backup and refuse to start with a clear message |
| D3 | WAL file grows unbounded | P2 | `wal_checkpoint(TRUNCATE)` on idle and on quit |
| D4 | 🔴 SQLITE_BUSY from sidecar + main writing | P1 | `busy_timeout=5000`; all sidecar writes funnel through main over RPC — **the Python process never opens the DB for writing** |
| D5 | 100,000 items | P1 | Virtualisation, indexed queries, keyset (not OFFSET) pagination. Seed and test at this scale. |
| D6 | 1 TB library | P2 | Storage screen handles the numbers; no full-library scan on startup |
| D7 | File deleted outside the app | P1 | Background reconciliation marks `status='missing'`; grid shows it; Locate action rebinds |
| D8 | File renamed outside the app | P2 | The uuid suffix lets a scan re-match by hash |
| D9 | Thumbnail cache deleted | P2 | Regenerate on demand; `.cache` is documented as safe to delete |
| D10 | Thumbnail generation fails | P2 | Fall back to a dominant-colour tile plus a type glyph; never a broken image |
| D11 | Orphaned derived files | P3 | Monthly cleanup job removes derived files with no DB row |
| D12 | Clock skew / system time changed | P3 | All timestamps UTC ISO-8601; sorting stays stable |
| D13 | Backup restore from an older schema | P1 | Restored DB runs through migrations normally |
| D14 | Trash with 10,000 items | P2 | Empty Trash batches deletes and shows progress |
| D15 | Soft-deleted item still referenced by a board | P1 | Board node shows a "deleted" placeholder with a Restore action; never a blank card |

---

## E. Library, search, tags

| # | Case | P | Required handling |
|---|---|---|---|
| E1 | 🔴 FTS5 syntax chars in search (`"`, `*`, `(`, `NEAR`) | P1 | Escape or quote user input before querying, or the query throws. Offer an advanced mode for raw syntax. |
| E2 | Empty search | P2 | Returns everything; doesn't run a pointless FTS query |
| E3 | Single-character search | P2 | Trigram index handles it; debounce protects performance |
| E4 | 🔴 Bengali / CJK search | P1 | `unicode61 remove_diacritics 2` plus a trigram index. Test with real Bengali text in CI. |
| E5 | Search matches only a transcript | P1 | Show the matching snippet with the term highlighted — otherwise the result looks wrong |
| E6 | Search returns 20,000 results | P2 | Virtualised; count shown; relevance-ordered |
| E7 | Filter combination yields zero | P2 | Empty state naming which filters are active, with one-click clear |
| E8 | Tag renamed to an existing tag's name | P1 | Offer Merge instead of failing; merge rewrites `item_tag` and sets `merged_into` |
| E9 | Tag deleted while in use | P1 | Show the usage count; cascade removes the associations; offer undo |
| E10 | Tag with leading/trailing whitespace or mixed case | P1 | Normalise on write: trim, NFC, lowercase for the slug, preserve display case |
| E11 | Duplicate tag via different case ("Nike"/"nike") | P1 | Unique slug prevents it; the existing tag is reused |
| E12 | 500 tags on one item | P3 | UI collapses after 8 with "+N more" |
| E13 | 5,000 tags in the library | P2 | Tag picker is virtualised and search-first |
| E14 | Bulk tag 5,000 selected items | P1 | Single transaction, progress, cancellable, undoable |
| E15 | Date filter across timezones | P2 | Store UTC, filter in local time, label clearly |
| E16 | Sort by a null field | P2 | Nulls last, consistently |
| E17 | Item selected, then deleted by a background job | P2 | Selection reconciles; no crash on a stale id |
| E18 | 🔴 Re-analysis overwrites a user's tag | P1 | Impossible by schema: `item_tag.source` separates them. Explicit test. |
| E19 | 🔴 Rejected suggestion returns after re-analysis | P1 | `item_tag_rejected` tombstones. Explicit test. |
| E20 | Smart Collection whose filter now matches nothing | P2 | Shows an empty state and an Edit filter action |

---

## F. Analysis pipeline

| # | Case | P | Required handling |
|---|---|---|---|
| F1 | No GPU | P1 | Auto-select CPU, smaller model, concurrency 1; honest time estimates in the UI |
| F2 | 🔴 GPU out of memory | P1 | Catch, retry once at the next smaller model, then `skipped` with a reason |
| F3 | GPU in use by another app (After Effects, a game) | P2 | OOM path handles it; offer "pause while other apps need the GPU" |
| F4 | Model file missing or corrupt | P1 | Checksum on load; re-download with progress |
| F5 | Model download fails / offline | P1 | Analysis queues and waits; clear banner; features degrade, nothing breaks |
| F6 | Video has no audio track | P1 | Skip transcription, mark `skipped`, not `failed` — the distinction matters in the UI |
| F7 | 🔴 Music-only video → Whisper hallucination loop | P1 | VAD filter **on** by default; also detect repeated-segment output and discard |
| F8 | 🔴 Mixed Bengali/English code-switching | P1 | Per-segment language detection; store the set in `transcript.languages`; needs `medium`+ |
| F9 | Very quiet or very loud audio | P2 | Loudness-normalise the extracted audio before transcription |
| F10 | 3-hour video transcription | P2 | Chunked processing with incremental progress; resumable at the chunk level |
| F11 | Speech in an unsupported language | P2 | Store with the detected language; don't claim a bad transcript is good |
| F12 | Static video (talking head) → 1 scene | P2 | Correct. Don't force a minimum count. |
| F13 | 🔴 Strobing video → 3,000 scenes | P1 | Cap at 500; minimum scene length 0.4 s; note the cap in the UI |
| F14 | Variable frame rate source | P1 | Normalise timestamps via FFprobe; VFR is why naive frame extraction lands on the wrong frame |
| F15 | Corrupt or truncated video | P1 | `status='quarantined'`; offer "Repair with FFmpeg" (`-err_detect ignore_err`) |
| F16 | 10-bit / HDR source | P2 | Tone-map when generating thumbnails or they come out grey and washed |
| F17 | Rotated video (metadata rotation) | P1 | Honour the rotation flag in thumbnails, scenes and exports |
| F18 | Portrait 9:16 reel | P1 | Correct aspect in grid, detail, frames and exports. This is the most common shape in the library. |
| F19 | OCR finds nothing | P2 | No brand suggested; not an error |
| F20 | OCR misreads a stylised logo | P2 | Never auto-apply below 0.75; show as a suggestion chip |
| F21 | Brand suggestion wrong, user corrects it | P1 | Writes `brand_user`; re-analysis never touches it |
| F22 | Two brands in one video | P2 | Store the top candidate; the user can edit; a brand *tag* can carry others |
| F23 | Ollama not installed (VLM enabled) | P2 | Detect, explain, link; disable the feature cleanly |
| F24 | Ollama running but the model isn't pulled | P2 | Offer to pull with progress |
| F25 | Sidecar crashes | P1 | Supervisor restarts with backoff ×5, then marks the lane degraded and tells the user |
| F26 | Sidecar hangs | P1 | Per-job timeout (default 30 min); kill and retry |
| F27 | 🔴 App closed mid-analysis | P1 | Lease expiry reclaims the job on next launch; idempotent writes mean partial work is safe |
| F28 | Battery power | P2 | `pause_on_battery` default true; banner explains |
| F29 | Thermal throttling | P3 | Nothing special; concurrency caps already limit load |
| F30 | 500 items queued at once | P1 | Queue stays responsive; UI never blocks; aggregate ETA shown |
| F31 | User edits a transcript, then requests re-analysis | P1 | `is_edited=1` blocks it; a re-analysis offers to skip it, with an explicit override |
| F32 | Analysis partially succeeds | P1 | `analysis_state='partial'`; per-stage status visible in the detail view; retry per stage |

---

## G. Exports

| # | Case | P | Required handling |
|---|---|---|---|
| G1 | GIF export longer than 30 s | P2 | Warn about file size; suggest a lower FPS or width |
| G2 | 🔴 GIF looks banded and ugly | P1 | Two-pass `palettegen`/`paletteuse`. One-pass GIF is unacceptable for this audience. |
| G3 | GIF over 100 MB | P2 | Live size estimate; warn above 25 MB before export |
| G4 | In point after out point | P1 | Clamp in the UI; impossible to submit |
| G5 | Frame time beyond duration | P1 | Clamp to `duration - 1 frame` |
| G6 | Frame export from a VFR source | P1 | Seek by timestamp, not frame index |
| G7 | Export target folder deleted mid-export | P2 | Re-create or prompt; don't lose the work |
| G8 | Export filename collides | P1 | `(2)` numbering; never silently overwrite |
| G9 | Export of 400 scene frames | P1 | Batched with progress and a working cancel; partial output kept |
| G10 | Export cancelled | P1 | Clean up partial files; the DB records nothing |
| G11 | Export to a read-only location | P1 | Pre-flight write check |
| G12 | Export path over 260 chars | P1 | Truncate the title component; warn |
| G13 | Transparent source (PNG, ProRes 4444) | P2 | Preserve alpha for PNG/WebP; flatten for JPG with a stated background |
| G14 | 🔴 Deck export with 60 videos | P1 | Videos become poster frames with clickable source links; never embed 60 videos in a PPTX |
| G15 | Deck export with non-Latin text | P2 | Embed a font or use a safe fallback; test with Bengali |
| G16 | Moodboard export with a huge node count | P2 | Cap per slide (default 12) and paginate |

---

## H. Chrome extension

| # | Case | P | Required handling |
|---|---|---|---|
| H1 | 🔴 App not running | P1 | Queue in `chrome.storage.local`, badge the count, flush on next successful ping |
| H2 | 🔴 All ports in the probe range taken | P1 | Fall back to a user-entered port in options; app shows its port in Settings |
| H3 | Not paired | P1 | Save attempt opens the options page with a pairing prompt |
| H4 | Token revoked / app reinstalled | P1 | 401 → clear the stored token → prompt to re-pair |
| H5 | 🔴 MV3 service worker sleeps | P1 | No long-lived state in the worker; re-read storage on each event; use alarms not timers |
| H6 | 🔴 Site DOM changes break the overlay button | P1 | `MutationObserver` re-injection; **and** the context-menu path, which never breaks, as the documented primary route |
| H7 | Overlay button collides with site UI | P2 | High z-index, shadow DOM for isolation, offset on collision detection |
| H8 | Site CSP blocks the injected style | P2 | Shadow DOM with inline styles avoids it |
| H9 | Infinite scroll adds items | P2 | Observer picks up new nodes; multi-select state keyed by a stable item id |
| H10 | Multi-select across a page navigation | P2 | Clear selection on navigation; warn if a selection is pending |
| H11 | 50 items multi-selected | P2 | Batch POST; app expands into the queue with the B4 confirmation |
| H12 | Save the same item twice | P2 | App dedupes; extension shows "already saved" |
| H13 | Extension updated, app not (protocol mismatch) | P1 | Version in the ping response; mismatch shows "update the app" |
| H14 | Another extension or page probes the local port | P1 | Bearer token + `Origin` check against the extension id; reject everything else |
| H15 | User has two Chrome profiles | P2 | Each profile pairs separately; multiple tokens allowed |
| H16 | Incognito | P3 | Works if the user enables it; document it |
| H17 | Firefox / Edge | P3 | Edge works (Chromium). Firefox out of scope v1. |
| H18 | Web Store review rejects the listing | P1 | Unlisted listing reduces risk; have a sideload CRX + docs as a fallback. **Start the review in week 1 of Phase 3.** |

---

## I. Boards

| # | Case | P | Required handling |
|---|---|---|---|
| I1 | 🔴 100 videos autoplaying | P1 | `IntersectionObserver`, max 6 concurrent, muted, pause off-screen, pause under 50% zoom, pause on window blur. All four rules. |
| I2 | 500 nodes on one board | P1 | Viewport culling + flat colour tiles below 40% zoom |
| I3 | 🔴 Nested board cycle (A contains B contains A) | P1 | Cycle detection on link; refuse with an explanation. The schema allows the shape. |
| I4 | Deeply nested boards (10 levels) | P2 | Breadcrumb collapses with a "…" menu |
| I5 | Node dragged outside any column | P2 | Becomes a free canvas node at the drop point |
| I6 | Column deleted with children | P1 | Confirm; offer "move contents to canvas" instead of deleting them |
| I7 | 🔴 "Remove from board" vs "Delete from library" | P1 | Visually separated, divider between them, destructive one in `--danger`, first use confirms with an explanation |
| I8 | Item deleted from the library while on a board | P1 | Node becomes a placeholder with Restore; never a blank card |
| I9 | Paste a URL on the board while offline | P2 | Placeholder card with a "waiting for network" state; completes on reconnect |
| I10 | Paste a URL that fails to download | P2 | Placeholder shows the error with Retry and Remove |
| I11 | 🔴 Undo across an async operation | P1 | The op log records the inverse at *apply* time, not at request time; an in-flight download is cancelled by undo, not reversed afterwards |
| I12 | Undo after 200 operations | P2 | Op log capped at 500 per board; older ops compacted |
| I13 | Two windows on the same board | P2 | Single-window-per-board lock, or focus the existing window |
| I14 | Board saved mid-drag, app crashes | P1 | 400 ms debounce means at most one drag is lost; op log recovers the rest |
| I15 | Node at extreme coordinates | P2 | Clamp to ±100,000; "Fit to content" always recoverable |
| I16 | Zoom to 10% with 500 nodes | P1 | Flat tiles below 40%; no video elements mounted |
| I17 | Text node with 50,000 characters | P2 | Cap at 20,000 with a warning; virtualise the editor |
| I18 | Music node autoplay | P2 | Never autoplay audio; one board-level audio playback at a time |
| I19 | Auto-sync target collection deleted | P2 | Fall back to no sync; notify once |
| I20 | Sticker SVG contains a script | P1 | DOMPurify sanitise on import; strip `<script>`, `<foreignObject>`, external refs |
| I21 | Board with no nodes exported to a deck | P2 | Disable the export button with a tooltip |

---

## J. AI helper

| # | Case | P | Required handling |
|---|---|---|---|
| J1 | 🔴 Prompt injection via a video caption or transcript | P1 | Library content delimited and labelled untrusted in the system prompt; allowlist contains nothing destructive; **every action user-confirmed**. The confirm step is the real defence. |
| J2 | Model proposes an action outside the allowlist | P1 | Rejected at the tool layer; shown as "I can't do that" |
| J3 | Model hallucinates item ids | P1 | Every id resolved against the DB before preview; unresolvable → the plan is rejected |
| J4 | Model proposes renaming 5,000 items | P1 | Preview shows the full count prominently; a scrollable before/after table; a second confirm above 100 items |
| J5 | 🔴 User confirms, then regrets | P1 | One transaction with a recorded inverse; a single Undo reverts the whole batch |
| J6 | Ollama goes away mid-conversation | P2 | Graceful error; conversation preserved; retry |
| J7 | Model returns malformed JSON | P2 | Schema-validate; retry once with a repair prompt; then fail cleanly |
| J8 | Context too large | P2 | RAG retrieval, top-k only; never dump the library |
| J9 | Model is very slow on a weak machine | P2 | Streaming response, a visible cancel, an honest "this may take a minute" |
| J10 | Rename produces a filename collision | P1 | Sanitiser + collision numbering apply to AI renames identically |
| J11 | Rename produces an invalid Windows filename | P1 | Same sanitiser. The AI path must not bypass it. |
| J12 | 🔴 AI action touches the main library when scoped to a board | P1 | Scope selector is enforced at the tool layer, not just in the prompt |

---

## K. Performance and resources

| # | Case | P | Required handling |
|---|---|---|---|
| K1 | Memory leak over an 8-hour session | P1 | Soak test in CI; unmount video elements; revoke object URLs; unmount WebGL contexts |
| K2 | 60 videos playing → VRAM exhaustion | P1 | The I1 concurrency cap |
| K3 | Grid scroll stutters | P1 | Virtualisation + `content-visibility: auto` + decoded-image cache cap |
| K4 | Thumbnail generation saturates the CPU | P2 | `cpu` lane concurrency capped at cores/2 |
| K5 | App unresponsive during a big query | P1 | All DB work in main; heavy queries chunked; renderer never blocks |
| K6 | Startup slow with a large library | P1 | No full scan at startup; counts from indexed queries; reconciliation is a background job |
| K7 | 3D scene on integrated graphics | P2 | Capability gate → static fallback |
| K8 | Fan noise from an idle 3D scene | P2 | `frameloop="demand"`, unmount off-screen. Idle CPU under 1%. |

---

## L. Accessibility and internationalisation

| # | Case | P | Required handling |
|---|---|---|---|
| L1 | `prefers-reduced-motion` | P1 | No 3D mount, no springs, no stagger |
| L2 | Keyboard-only user | P1 | Every action reachable; visible focus; dialogs trap and restore focus |
| L3 | Screen reader | P2 | `aria-label` on icon buttons; grid as listbox; live regions for job completion |
| L4 | High-contrast Windows mode | P2 | Respect `forced-colors`; don't rely on colour alone |
| L5 | 175% display scaling | P2 | No clipping, no overlap |
| L6 | Bengali UI text (if localised later) | P3 | No hard-coded strings; `rem` sizing; `dir="auto"` on user content |
| L7 | Colour-blind user | P1 | No state communicated by colour alone — ring + checkbox, icon + text, dashed border + distinct actions |

---

## Test-corpus summary

Build these 30 fixtures in Phase 2 and reuse them in every later phase:

4K 60fps · VFR · HDR/10-bit · HEVC · AV1 · VP9 · ProRes · no audio track · music-only · Bengali speech · mixed Bengali/English · 3-hour · 2-second · rotated-metadata · portrait 9:16 · 10,000-char title · emoji-only title · RTL title · reserved-name title · corrupt/truncated · 0-byte · animated GIF · transparent PNG · CMYK JPEG · Instagram carousel · Pinterest board URL · password-protected Vimeo · age-restricted YouTube · deleted URL · DRM URL.

---

## The ten that sink projects

If time is short, these are the ones to handle first. Every one is cheap now and expensive later.

1. **A1 / A2** — code signing and antivirus false positives. Start the certificate in week 2.
2. **A6** — library inside OneDrive. Silently destroys performance and the user's cloud quota.
3. **B34 / B30 / B27** — Windows path length, grapheme-safe truncation, filename sanitisation.
4. **B13** — rate-limit handling that pauses the lane instead of retrying into a ban.
5. **D4** — one writer to SQLite. Decide this on day one; retrofitting is a rewrite.
6. **E18 / E19** — AI never overwrites user data; rejections stick. This is the product's stated principle.
7. **F7** — Whisper hallucination loops on music. The most common complaint about Whisper tools.
8. **F27** — resumable jobs. Without leasing, one crash means a permanently stuck queue.
9. **I1** — board video autoplay limits. Without all four rules, a big board freezes the machine.
10. **I7** — "remove from board" vs "delete from library". The one mistake that loses a user's work and their trust in one click.
