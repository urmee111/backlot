import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import type { Database as Db } from 'better-sqlite3'
import { migrate, getSchemaVersion, pendingMigrations, LATEST_VERSION, DatabaseTooNewError } from './migrate'
import { applyPragmas, checkIntegrity } from './index'

/**
 * Real SQLite, in memory. These assert the properties that protect a user's
 * library: migrations are idempotent, failures roll back, a newer database is
 * refused, and the schema's cascades actually fire.
 */

let db: Db

beforeEach(() => {
  db = new Database(':memory:')
  applyPragmas(db)
})

afterEach(() => {
  if (db.open) db.close()
})

describe('migration runner', () => {
  it('takes a fresh database to the latest version', () => {
    expect(getSchemaVersion(db)).toBe(0)
    const result = migrate(db)
    expect(result.from).toBe(0)
    expect(result.to).toBe(LATEST_VERSION)
    expect(result.applied).toContain('001_initial')
  })

  it('is idempotent — a second run applies nothing', () => {
    migrate(db)
    const second = migrate(db)
    expect(second.applied).toEqual([])
    expect(second.to).toBe(LATEST_VERSION)
  })

  it('refuses a database from a newer app version (A19)', () => {
    migrate(db)
    db.pragma(`user_version = ${LATEST_VERSION + 5}`)
    expect(() => migrate(db)).toThrow(DatabaseTooNewError)
  })

  it('reports nothing pending once current', () => {
    expect(pendingMigrations(LATEST_VERSION)).toEqual([])
    expect(pendingMigrations(0).length).toBeGreaterThan(0)
  })

  it('leaves the database usable and intact afterwards', () => {
    migrate(db)
    expect(checkIntegrity(db)).toBeNull()
  })
})

describe('schema shape', () => {
  beforeEach(() => migrate(db))

  const tables = (): string[] =>
    (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>)
      .map((r) => r.name)

  it('creates the core tables', () => {
    const names = tables()
    for (const t of ['item', 'tag', 'item_tag', 'transcript', 'scene', 'frame', 'collection', 'board', 'job', 'setting']) {
      expect(names).toContain(t)
    }
  })

  it('seeds the sources', () => {
    const count = db.prepare('SELECT COUNT(*) AS n FROM source').get() as { n: number }
    expect(count.n).toBeGreaterThanOrEqual(6)
    const slugs = (db.prepare('SELECT slug FROM source').all() as Array<{ slug: string }>).map((r) => r.slug)
    expect(slugs).toEqual(expect.arrayContaining(['instagram', 'youtube', 'pinterest', 'dribbble', 'vimeo']))
  })

  it('creates both full-text indexes', () => {
    expect(tables()).toContain('item_fts')
    expect(tables()).toContain('item_fts_trigram')
  })

  it('exposes the library view', () => {
    const views = (
      db.prepare("SELECT name FROM sqlite_master WHERE type='view'").all() as Array<{ name: string }>
    ).map((r) => r.name)
    expect(views).toContain('v_library')
  })
})

describe('data integrity rules', () => {
  beforeEach(() => migrate(db))

  const insertItem = (uuid: string, title = 'A clip'): number => {
    const info = db
      .prepare(
        `INSERT INTO item (uuid, source_id, kind, title)
         VALUES (?, (SELECT id FROM source WHERE slug='instagram'), 'video', ?)`
      )
      .run(uuid, title)
    return Number(info.lastInsertRowid)
  }

  it('enforces foreign keys (they are OFF unless the pragma is set)', () => {
    expect(() =>
      db.prepare(`INSERT INTO item (uuid, source_id, kind, title) VALUES ('x', 9999, 'video', 't')`).run()
    ).toThrow(/FOREIGN KEY/i)
  })

  it('rejects an unknown item kind', () => {
    expect(() =>
      db
        .prepare(
          `INSERT INTO item (uuid, source_id, kind, title)
           VALUES ('y', (SELECT id FROM source WHERE slug='youtube'), 'hologram', 't')`
        )
        .run()
    ).toThrow(/CHECK/i)
  })

  it('deduplicates on canonical_url for live items only (B17)', () => {
    const id = insertItem('u1')
    db.prepare('UPDATE item SET canonical_url = ? WHERE id = ?').run('https://x/1', id)

    expect(() => {
      const id2 = insertItem('u2')
      db.prepare('UPDATE item SET canonical_url = ? WHERE id = ?').run('https://x/1', id2)
    }).toThrow(/UNIQUE/i)

    // Soft-deleting the first frees the URL again — the partial index excludes
    // rows with deleted_at set.
    db.prepare('UPDATE item SET deleted_at = ? WHERE id = ?').run('2026-12-09T00:00:00Z', id)
    const id3 = insertItem('u3')
    expect(() =>
      db.prepare('UPDATE item SET canonical_url = ? WHERE id = ?').run('https://x/1', id3)
    ).not.toThrow()
  })

  it('cascades transcript and scenes when an item is hard-deleted', () => {
    const id = insertItem('u4')
    db.prepare(`INSERT INTO transcript (item_id, model, full_text) VALUES (?, 'test', 'hello')`).run(id)
    db.prepare(`INSERT INTO scene (item_id, idx, start_ms, end_ms) VALUES (?, 0, 0, 1000)`).run(id)

    db.prepare('DELETE FROM item WHERE id = ?').run(id)

    expect((db.prepare('SELECT COUNT(*) AS n FROM transcript').get() as { n: number }).n).toBe(0)
    expect((db.prepare('SELECT COUNT(*) AS n FROM scene').get() as { n: number }).n).toBe(0)
  })

  it('keeps AI tags and user tags in separate rows (E18)', () => {
    const id = insertItem('u5')
    db.prepare(`INSERT INTO tag (name, slug) VALUES ('motion graphics','motion-graphics')`).run()
    const tagId = (db.prepare(`SELECT id FROM tag WHERE slug='motion-graphics'`).get() as { id: number }).id

    db.prepare(`INSERT INTO item_tag (item_id, tag_id, source, confidence) VALUES (?,?,'clip',0.4)`).run(id, tagId)
    db.prepare(`INSERT INTO item_tag (item_id, tag_id, source) VALUES (?,?,'user')`).run(id, tagId)

    const rows = db.prepare('SELECT source FROM item_tag WHERE item_id = ?').all(id) as Array<{ source: string }>
    expect(rows).toHaveLength(2)

    // Re-analysis deletes only its own rows; the user's survives.
    db.prepare(`DELETE FROM item_tag WHERE item_id = ? AND source = 'clip'`).run(id)
    const after = db.prepare('SELECT source FROM item_tag WHERE item_id = ?').all(id) as Array<{ source: string }>
    expect(after).toEqual([{ source: 'user' }])
  })

  it('refuses a collection that is its own parent', () => {
    db.prepare(`INSERT INTO collection (uuid, name) VALUES ('c1','Brand refs')`).run()
    const id = (db.prepare(`SELECT id FROM collection WHERE uuid='c1'`).get() as { id: number }).id
    expect(() => db.prepare('UPDATE collection SET parent_id = ? WHERE id = ?').run(id, id)).toThrow(
      /own parent/i
    )
  })

  it('prevents duplicate queued jobs via the dedupe key', () => {
    const id = insertItem('u6')
    db.prepare(`INSERT INTO job (uuid, type, item_id, dedupe_key) VALUES ('j1','transcribe',?,'transcribe:6')`).run(id)
    expect(() =>
      db.prepare(`INSERT INTO job (uuid, type, item_id, dedupe_key) VALUES ('j2','transcribe',?,'transcribe:6')`).run(id)
    ).toThrow(/UNIQUE/i)
  })

  it('updates updated_at on change', () => {
    const id = insertItem('u7')
    const before = (db.prepare('SELECT updated_at FROM item WHERE id=?').get(id) as { updated_at: string }).updated_at
    db.prepare('UPDATE item SET title = ? WHERE id = ?').run('Renamed', id)
    const after = (db.prepare('SELECT updated_at FROM item WHERE id=?').get(id) as { updated_at: string }).updated_at
    expect(after >= before).toBe(true)
  })
})

describe('full-text search', () => {
  beforeEach(() => migrate(db))

  it('indexes and finds Bengali text (E4)', () => {
    db.prepare(
      `INSERT INTO item_fts (rowid, title, caption, author_name, brand, tags, transcript)
       VALUES (1, 'বিজ্ঞাপন', '', '', '', '', 'এটি একটি পরীক্ষা')`
    ).run()
    const hits = db.prepare(`SELECT rowid FROM item_fts WHERE item_fts MATCH ?`).all('বিজ্ঞাপন')
    expect(hits).toHaveLength(1)
  })

  it('supports substring matching through the trigram index', () => {
    db.prepare(`INSERT INTO item_fts_trigram (rowid, title, tags, brand) VALUES (1, 'motion graphics reel','','')`).run()
    const hits = db.prepare(`SELECT rowid FROM item_fts_trigram WHERE item_fts_trigram MATCH ?`).all('graphi')
    expect(hits).toHaveLength(1)
  })
})
