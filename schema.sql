-- =============================================================================
-- Backlot — SQLite schema (migration 001_initial)
--
-- Design rules enforced here:
--   * One `item` table for every media type. Video-only data lives in side
--     tables so the grid query never joins what it doesn't need.
--   * All file paths are stored RELATIVE to the library root, so the whole
--     library folder can be moved or put on an external drive and still open.
--   * Nothing is hard-deleted by default (`deleted_at`), so the AI helper and
--     bulk actions are always undoable.
--   * Every AI-produced value carries a confidence and a `source` so the UI can
--     show "suggested" vs "yours", and a user edit can never be overwritten by
--     a later re-analysis. This is the single most important rule in the file.
--
-- PRAGMAs applied at every connection open (not stored in the file):
--   PRAGMA journal_mode = WAL;        -- concurrent read while worker writes
--   PRAGMA synchronous  = NORMAL;     -- safe with WAL, much faster
--   PRAGMA foreign_keys = ON;         -- OFF by default in SQLite. Must set.
--   PRAGMA busy_timeout = 5000;       -- Python sidecar + Node both write
--   PRAGMA temp_store   = MEMORY;
--   PRAGMA mmap_size    = 268435456;
-- =============================================================================

PRAGMA user_version = 1;

-- -----------------------------------------------------------------------------
-- Core
-- -----------------------------------------------------------------------------

CREATE TABLE source (
  id              INTEGER PRIMARY KEY,
  slug            TEXT    NOT NULL UNIQUE,   -- 'instagram' | 'pinterest' | ...
  display_name    TEXT    NOT NULL,
  folder_name     TEXT    NOT NULL,          -- subfolder under library root
  adapter         TEXT    NOT NULL,          -- 'yt-dlp' | 'gallery-dl' | 'manual'
  is_enabled      INTEGER NOT NULL DEFAULT 1,
  needs_cookies   INTEGER NOT NULL DEFAULT 0,
  sort_order      INTEGER NOT NULL DEFAULT 0
);

INSERT INTO source (slug, display_name, folder_name, adapter, needs_cookies, sort_order) VALUES
  ('instagram', 'Instagram', 'Instagram', 'yt-dlp',     1, 10),
  ('youtube',   'YouTube',   'YouTube',   'yt-dlp',     0, 20),
  ('vimeo',     'Vimeo',     'Vimeo',     'yt-dlp',     0, 30),
  ('pinterest', 'Pinterest', 'Pinterest', 'gallery-dl', 0, 40),
  ('dribbble',  'Dribbble',  'Dribbble',  'gallery-dl', 0, 50),
  ('tiktok',    'TikTok',    'TikTok',    'yt-dlp',     0, 60),
  ('upload',    'Uploaded',  'Uploads',   'manual',     0, 90),
  ('recording', 'Recorded',  'Recordings','manual',     0, 95),
  ('other',     'Other',     'Other',     'yt-dlp',     0, 99);

-- -----------------------------------------------------------------------------
-- item — the one row every piece of media gets
-- -----------------------------------------------------------------------------

CREATE TABLE item (
  id              INTEGER PRIMARY KEY,
  uuid            TEXT    NOT NULL UNIQUE,   -- stable across export/import
  source_id       INTEGER NOT NULL REFERENCES source(id),

  kind            TEXT    NOT NULL CHECK (kind IN
                    ('video','image','gif','audio','document','frame')),

  -- Naming. `title` is what the user sees and may rename; `original_title` is
  -- what the platform gave us and is never overwritten.
  title           TEXT    NOT NULL,
  original_title  TEXT,
  caption         TEXT,
  author_name     TEXT,
  author_handle   TEXT,

  -- Provenance
  source_url      TEXT,                      -- exact URL the user pasted
  canonical_url   TEXT,                      -- normalised; used for dedupe
  source_post_id  TEXT,                      -- platform's own id when known
  published_at    TEXT,                      -- ISO8601 UTC, from the platform
  added_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),

  -- Files (relative to library root, forward slashes, NFC-normalised)
  rel_path        TEXT,                      -- NULL until download completes
  rel_thumb_path  TEXT,
  rel_poster_path TEXT,                      -- animated webp/mp4 hover preview
  file_size       INTEGER,
  file_hash       TEXT,                      -- BLAKE3 of the media bytes
  mime_type       TEXT,
  ext             TEXT,

  -- Media properties
  duration_ms     INTEGER,
  width           INTEGER,
  height          INTEGER,
  fps             REAL,
  has_audio       INTEGER,
  video_codec     TEXT,
  audio_codec     TEXT,
  bitrate         INTEGER,
  dominant_color  TEXT,                      -- '#RRGGBB', for grid placeholders

  -- Lifecycle
  status          TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN
                    ('pending','downloading','ready','failed','missing','quarantined')),
  error_code      TEXT,
  error_detail    TEXT,

  -- Analysis state, denormalised so the grid can show per-item progress
  -- without joining the job table.
  analysis_state  TEXT    NOT NULL DEFAULT 'queued' CHECK (analysis_state IN
                    ('queued','running','done','partial','failed','skipped')),
  transcribed_at  TEXT,
  scenes_at       TEXT,
  tagged_at       TEXT,
  brand_at        TEXT,

  -- Brand: AI-suggested value and the user's override, kept apart forever.
  brand_suggested TEXT,
  brand_confidence REAL,
  brand_user      TEXT,

  is_favorite     INTEGER NOT NULL DEFAULT 0,
  rating          INTEGER CHECK (rating BETWEEN 0 AND 5),
  notes           TEXT,

  deleted_at      TEXT                       -- soft delete; NULL = live
);

CREATE INDEX idx_item_added        ON item(added_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_item_source_kind  ON item(source_id, kind) WHERE deleted_at IS NULL;
CREATE INDEX idx_item_status       ON item(status);
CREATE INDEX idx_item_analysis     ON item(analysis_state) WHERE deleted_at IS NULL;
CREATE INDEX idx_item_hash         ON item(file_hash);
CREATE UNIQUE INDEX idx_item_canonical
  ON item(canonical_url) WHERE canonical_url IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX idx_item_favorite     ON item(is_favorite) WHERE is_favorite = 1 AND deleted_at IS NULL;

-- Keep updated_at honest.
CREATE TRIGGER trg_item_touch AFTER UPDATE ON item
FOR EACH ROW WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE item SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id;
END;

-- A carousel post (Instagram) becomes one parent + N children.
CREATE TABLE item_relation (
  parent_id   INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  child_id    INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  relation    TEXT    NOT NULL CHECK (relation IN ('carousel','derived_frame','derived_gif','variant')),
  position    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (parent_id, child_id, relation)
);
CREATE INDEX idx_relation_child ON item_relation(child_id);

-- -----------------------------------------------------------------------------
-- Tags
-- -----------------------------------------------------------------------------

CREATE TABLE tag (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL,
  slug        TEXT    NOT NULL UNIQUE,       -- lowercased, trimmed, NFC
  category    TEXT    NOT NULL DEFAULT 'general' CHECK (category IN
                ('general','style','technique','subject','mood','brand','format')),
  color       TEXT,
  is_pinned   INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  merged_into INTEGER REFERENCES tag(id)     -- set when a tag is merged, not deleted
);
CREATE INDEX idx_tag_category ON tag(category) WHERE merged_into IS NULL;

CREATE TABLE item_tag (
  item_id     INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  tag_id      INTEGER NOT NULL REFERENCES tag(id)  ON DELETE CASCADE,
  -- 'user' always wins. A re-analysis may update 'clip'/'vlm'/'ocr' rows but
  -- must never touch or delete a 'user' row, and must never re-add a tag the
  -- user has explicitly rejected (see item_tag_rejected).
  source      TEXT    NOT NULL CHECK (source IN ('user','clip','vlm','ocr','transcript','rule')),
  confidence  REAL,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (item_id, tag_id, source)
);
CREATE INDEX idx_item_tag_tag ON item_tag(tag_id);

-- Tombstones for suggestions the user dismissed. Prevents the pipeline from
-- re-suggesting the same wrong tag every time the item is re-analysed.
CREATE TABLE item_tag_rejected (
  item_id     INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  tag_id      INTEGER NOT NULL REFERENCES tag(id)  ON DELETE CASCADE,
  rejected_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (item_id, tag_id)
);

-- -----------------------------------------------------------------------------
-- Transcription
-- -----------------------------------------------------------------------------

CREATE TABLE transcript (
  item_id     INTEGER PRIMARY KEY REFERENCES item(id) ON DELETE CASCADE,
  language    TEXT,                          -- detected, ISO 639-1
  languages   TEXT,                          -- JSON array when code-switching
  model       TEXT    NOT NULL,              -- 'faster-whisper:large-v3'
  full_text   TEXT    NOT NULL,
  word_count  INTEGER,
  duration_ms INTEGER,
  is_edited   INTEGER NOT NULL DEFAULT 0,    -- user corrected it; never re-run
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE transcript_segment (
  id          INTEGER PRIMARY KEY,
  item_id     INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  idx         INTEGER NOT NULL,
  start_ms    INTEGER NOT NULL,
  end_ms      INTEGER NOT NULL,
  text        TEXT    NOT NULL,
  confidence  REAL,
  speaker     TEXT,
  UNIQUE (item_id, idx)
);
CREATE INDEX idx_segment_item_time ON transcript_segment(item_id, start_ms);

-- -----------------------------------------------------------------------------
-- Scenes
-- -----------------------------------------------------------------------------

CREATE TABLE scene (
  id              INTEGER PRIMARY KEY,
  item_id         INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  idx             INTEGER NOT NULL,
  start_ms        INTEGER NOT NULL,
  end_ms          INTEGER NOT NULL,
  rel_thumb_path  TEXT,                      -- first frame, cached
  score           REAL,                      -- detector confidence
  is_user_edited  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (item_id, idx)
);
CREATE INDEX idx_scene_item ON scene(item_id, start_ms);

-- -----------------------------------------------------------------------------
-- Frames (extracted stills + manual uploads)
-- -----------------------------------------------------------------------------

CREATE TABLE frame (
  id              INTEGER PRIMARY KEY,
  uuid            TEXT    NOT NULL UNIQUE,
  item_id         INTEGER REFERENCES item(id) ON DELETE SET NULL,  -- NULL = uploaded
  scene_id        INTEGER REFERENCES scene(id) ON DELETE SET NULL,
  source_ms       INTEGER,                   -- timestamp in the parent video
  rel_path        TEXT    NOT NULL,
  rel_thumb_path  TEXT,
  width           INTEGER,
  height          INTEGER,
  file_hash       TEXT,
  dominant_color  TEXT,
  palette         TEXT,                      -- JSON array of 5 hex swatches
  title           TEXT,
  is_favorite     INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at      TEXT
);
CREATE INDEX idx_frame_item    ON frame(item_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_frame_created ON frame(created_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE frame_tag (
  frame_id INTEGER NOT NULL REFERENCES frame(id) ON DELETE CASCADE,
  tag_id   INTEGER NOT NULL REFERENCES tag(id)   ON DELETE CASCADE,
  source   TEXT    NOT NULL DEFAULT 'user',
  PRIMARY KEY (frame_id, tag_id)
);

-- -----------------------------------------------------------------------------
-- Collections — nestable folders holding anything
-- -----------------------------------------------------------------------------

CREATE TABLE collection (
  id          INTEGER PRIMARY KEY,
  uuid        TEXT    NOT NULL UNIQUE,
  parent_id   INTEGER REFERENCES collection(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  description TEXT,
  cover_item_id INTEGER REFERENCES item(id) ON DELETE SET NULL,
  color       TEXT,
  icon        TEXT,                          -- sticker/emoji id
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_smart    INTEGER NOT NULL DEFAULT 0,
  smart_query TEXT,                          -- JSON filter spec when is_smart
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at  TEXT
);
CREATE INDEX idx_collection_parent ON collection(parent_id) WHERE deleted_at IS NULL;

-- Guard against a collection becoming its own ancestor.
CREATE TRIGGER trg_collection_no_self_parent
BEFORE UPDATE OF parent_id ON collection
FOR EACH ROW WHEN NEW.parent_id = NEW.id
BEGIN
  SELECT RAISE(ABORT, 'collection cannot be its own parent');
END;

CREATE TABLE collection_entry (
  collection_id INTEGER NOT NULL REFERENCES collection(id) ON DELETE CASCADE,
  entry_type    TEXT    NOT NULL CHECK (entry_type IN ('item','frame','board')),
  entry_id      INTEGER NOT NULL,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  added_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (collection_id, entry_type, entry_id)
);
CREATE INDEX idx_collection_entry_rev ON collection_entry(entry_type, entry_id);

-- -----------------------------------------------------------------------------
-- Boards (mood boards)
-- -----------------------------------------------------------------------------

CREATE TABLE board (
  id            INTEGER PRIMARY KEY,
  uuid          TEXT    NOT NULL UNIQUE,
  parent_board_id INTEGER REFERENCES board(id) ON DELETE CASCADE,  -- nested boards
  name          TEXT    NOT NULL,
  description   TEXT,
  cover_rel_path TEXT,
  background    TEXT,                        -- JSON: colour | texture | gradient
  -- Destination collection that board additions auto-sync into.
  sync_collection_id INTEGER REFERENCES collection(id) ON DELETE SET NULL,
  viewport      TEXT,                        -- JSON {x,y,zoom} last position
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at    TEXT
);
CREATE INDEX idx_board_parent ON board(parent_board_id) WHERE deleted_at IS NULL;

CREATE TABLE board_node (
  id          INTEGER PRIMARY KEY,
  uuid        TEXT    NOT NULL UNIQUE,
  board_id    INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  parent_node_id INTEGER REFERENCES board_node(id) ON DELETE CASCADE,  -- column membership
  node_type   TEXT    NOT NULL CHECK (node_type IN
                ('column','media','frame','note','todo','link','file','audio',
                 'sticker','embed','board_ref','divider','arrow')),
  -- Payload references, only one is used depending on node_type
  item_id     INTEGER REFERENCES item(id)   ON DELETE SET NULL,
  frame_id    INTEGER REFERENCES frame(id)  ON DELETE SET NULL,
  ref_board_id INTEGER REFERENCES board(id) ON DELETE SET NULL,
  content     TEXT,                          -- JSON: text, todo list, sticker id...
  x           REAL    NOT NULL DEFAULT 0,
  y           REAL    NOT NULL DEFAULT 0,
  w           REAL,
  h           REAL,
  rotation    REAL    NOT NULL DEFAULT 0,
  z_index     INTEGER NOT NULL DEFAULT 0,
  sort_order  INTEGER NOT NULL DEFAULT 0,    -- position inside a column
  style       TEXT,                          -- JSON: colour, radius, shadow
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_node_board  ON board_node(board_id, z_index);
CREATE INDEX idx_node_parent ON board_node(parent_node_id, sort_order);
CREATE INDEX idx_node_item   ON board_node(item_id);

-- Append-only operation log. Powers undo/redo and crash recovery without
-- rewriting the whole board document on every drag.
CREATE TABLE board_op (
  id          INTEGER PRIMARY KEY,
  board_id    INTEGER NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  op          TEXT    NOT NULL,              -- JSON patch
  inverse     TEXT    NOT NULL,              -- JSON patch to undo it
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (board_id, seq)
);

-- -----------------------------------------------------------------------------
-- Job queue — every long-running task, durable across restarts
-- -----------------------------------------------------------------------------

CREATE TABLE job (
  id            INTEGER PRIMARY KEY,
  uuid          TEXT    NOT NULL UNIQUE,
  type          TEXT    NOT NULL,            -- 'download' | 'probe' | 'thumbnail'
                                             -- | 'transcribe' | 'scenes' | 'tag_clip'
                                             -- | 'tag_vlm' | 'ocr_brand' | 'export_gif'
                                             -- | 'export_frames' | 'hash' | 'reanalyse'
  item_id       INTEGER REFERENCES item(id) ON DELETE CASCADE,
  payload       TEXT,                        -- JSON
  -- Idempotency: the same logical work must never be queued twice.
  dedupe_key    TEXT,
  priority      INTEGER NOT NULL DEFAULT 100,-- lower runs first
  lane          TEXT    NOT NULL DEFAULT 'cpu' CHECK (lane IN ('net','cpu','gpu','io')),
  status        TEXT    NOT NULL DEFAULT 'queued' CHECK (status IN
                  ('queued','leased','running','done','failed','cancelled','dead')),
  attempts      INTEGER NOT NULL DEFAULT 0,
  max_attempts  INTEGER NOT NULL DEFAULT 3,
  lease_owner   TEXT,                        -- worker id
  lease_until   TEXT,                        -- reclaim if the worker dies
  progress      REAL    NOT NULL DEFAULT 0,
  progress_note TEXT,
  error_code    TEXT,
  error_detail  TEXT,
  scheduled_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  started_at    TEXT,
  finished_at   TEXT
);
CREATE UNIQUE INDEX idx_job_dedupe ON job(dedupe_key)
  WHERE dedupe_key IS NOT NULL AND status IN ('queued','leased','running');
CREATE INDEX idx_job_pick ON job(status, lane, priority, scheduled_at);
CREATE INDEX idx_job_item ON job(item_id);

-- -----------------------------------------------------------------------------
-- Export history — so "export every scene's first frame" is reproducible
-- -----------------------------------------------------------------------------

CREATE TABLE export (
  id          INTEGER PRIMARY KEY,
  item_id     INTEGER REFERENCES item(id) ON DELETE SET NULL,
  kind        TEXT    NOT NULL CHECK (kind IN ('gif','frame','scene_frames','moodboard','collection')),
  settings    TEXT,                          -- JSON: fps, duration, width, in/out
  out_path    TEXT    NOT NULL,              -- absolute, outside the library
  file_count  INTEGER NOT NULL DEFAULT 1,
  total_bytes INTEGER,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- -----------------------------------------------------------------------------
-- Settings and secrets
-- -----------------------------------------------------------------------------

CREATE TABLE setting (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,                 -- JSON-encoded
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT INTO setting (key, value) VALUES
  ('schema_version',      '1'),
  ('theme',               '"system"'),
  ('motion',              '"full"'),
  ('library_root',        'null'),
  ('download_quality',    '"best<=1080"'),
  ('whisper_model',       '"medium"'),
  ('whisper_compute',     '"auto"'),
  ('vlm_enabled',         'false'),
  ('ollama_url',          '"http://127.0.0.1:11434"'),
  ('concurrency_net',     '3'),
  ('concurrency_cpu',     '2'),
  ('concurrency_gpu',     '1'),
  ('pause_on_battery',    'true'),
  ('extension_port',      '0');

-- -----------------------------------------------------------------------------
-- Full-text search
--
-- `unicode61 remove_diacritics 2` handles Bengali, accented Latin and emoji
-- stripping. A second trigram index gives substring matching ("graphi" finds
-- "motion graphics"), which unicode61 alone cannot do. Both are external-content
-- tables so the text is not stored twice.
-- -----------------------------------------------------------------------------

CREATE VIRTUAL TABLE item_fts USING fts5(
  title, caption, author_name, brand, tags, transcript,
  content = '',                              -- contentless; we populate manually
  tokenize = "unicode61 remove_diacritics 2"
);

CREATE VIRTUAL TABLE item_fts_trigram USING fts5(
  title, tags, brand,
  content = '',
  tokenize = "trigram"
);

-- FTS rows are rebuilt by the app whenever title/caption/tags/brand/transcript
-- change, inside the same transaction as the write. Triggers are deliberately
-- NOT used: tags and transcript live in other tables, so a trigger per source
-- table would fire many times for one logical change and is easy to get wrong.
-- A single `reindexItem(itemId)` function in the data layer owns this.

-- -----------------------------------------------------------------------------
-- Convenience view for the library grid (the hottest query in the app)
-- -----------------------------------------------------------------------------

CREATE VIEW v_library AS
SELECT
  i.id, i.uuid, i.kind, i.title, i.rel_thumb_path, i.rel_poster_path,
  i.duration_ms, i.width, i.height, i.dominant_color, i.status,
  i.analysis_state, i.is_favorite, i.added_at, i.published_at,
  COALESCE(i.brand_user, i.brand_suggested) AS brand,
  i.brand_user IS NOT NULL                  AS brand_is_user,
  s.slug AS source_slug, s.display_name AS source_name
FROM item i
JOIN source s ON s.id = i.source_id
WHERE i.deleted_at IS NULL;
