import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDB } from './db'
import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  backupCounts,
  currentCounts,
  exportBackup,
  importBackup,
  importLosesData,
  parseBackup,
  summarizeBackup,
  validateBackup,
} from './backup'

let db: AppDB
let n = 0

beforeEach(async () => {
  db = new AppDB(`test-${n++}`)
  await db.open()
})

afterEach(async () => {
  await db.delete()
})

async function seed(d: AppDB) {
  await d.checkins.bulkAdd([
    { date: '2026-11-24', doors: 40, sales: 1, housesEntered: 3, scriptsGiven: 12, updatedAt: 1 },
    { date: '2026-11-25', doors: 55, sales: 0, housesEntered: 2, scriptsGiven: 15, updatedAt: 2 },
  ])
  await d.areas.add({ id: 'a1', name: 'Not interested', type: 'Rebuttals', text: 'Q: ...', createdAt: 1, updatedAt: 1 })
  await d.items.add({ id: 'i1', areaId: 'a1', kind: 'drill', order: 0, prompt: "I'm busy", response: 'Totally get it...', box: 2, due: '2026-11-27', missCount: 1, createdAt: 1 })
  await d.reviews.add({ itemId: 'i1', areaId: 'a1', date: '2026-11-25', at: 5, correct: true })
  await d.tracks.add({ id: 't1', title: 'Rebuttals', text: 'hello', order: 0, voice: 'af_heart', createdAt: 1, updatedAt: 1 })
  await d.listens.add({ date: '2026-11-25', seconds: 900 })
  await d.settings.add({ key: 'offDays', value: [0] })
}

describe('backup', () => {
  it('round-trips every table through JSON', async () => {
    await seed(db)
    const backup = await exportBackup(db, new Date('2026-11-26T12:00:00Z'))
    expect(backup.format).toBe(BACKUP_FORMAT)
    expect(summarizeBackup(backup)).toBe('2 check-ins, 1 struggle area, 1 practice item, 1 track, 1 listening day')

    const parsed = parseBackup(JSON.stringify(backup))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const other = new AppDB(`test-${n++}`)
    await other.open()
    await importBackup(other, parsed.backup)
    expect(await other.checkins.count()).toBe(2)
    expect((await other.items.get('i1'))?.box).toBe(2)
    expect(await other.reviews.count()).toBe(1)
    expect((await other.settings.get('offDays'))?.value).toEqual([0])
    expect(await other.listens.get('2026-11-25')).toEqual({ date: '2026-11-25', seconds: 900 })
    await other.delete()
  })

  it('replaces existing data rather than merging', async () => {
    await seed(db)
    const backup = await exportBackup(db)
    await db.checkins.add({ date: '2026-11-26', doors: 1, sales: 0, housesEntered: 0, scriptsGiven: 0, updatedAt: 3 })
    await importBackup(db, backup)
    expect(await db.checkins.count()).toBe(2)
    expect(await db.checkins.get('2026-11-26')).toBeUndefined()
  })

  it('removes audio for tracks that are gone but keeps test audio', async () => {
    await seed(db)
    const backup = await exportBackup(db)
    const blob = new Blob(['x'])
    await db.audio.bulkAdd([
      { trackId: 't1', textHash: 'h', voice: 'af_heart', blob, durationSec: 1, createdAt: 1 },
      { trackId: 'gone', textHash: 'h', voice: 'af_heart', blob, durationSec: 1, createdAt: 1 },
      { trackId: 'lab:background', textHash: 'h', voice: '', blob, durationSec: 1, createdAt: 1 },
    ])
    await importBackup(db, backup)
    const keys = (await db.audio.toCollection().primaryKeys()).sort()
    expect(keys).toEqual(['lab:background', 't1'])
  })

  it('does not include generated audio in the export', async () => {
    await seed(db)
    await db.audio.add({ trackId: 't1', textHash: 'h', voice: 'af_heart', blob: new Blob(['x']), durationSec: 1, createdAt: 1 })
    const backup = await exportBackup(db)
    expect(Object.keys(backup.tables)).not.toContain('audio')
  })

  it('leaves data untouched when an import fails partway', async () => {
    await seed(db)
    const bad = structuredClone(await exportBackup(db))
    // Earlier tables get replaced first...
    bad.tables.checkins = [{ date: '2026-01-01', doors: 1, sales: 0, housesEntered: 0, scriptsGiven: 0, updatedAt: 9 }]
    bad.tables.areas = []
    // ...then the LAST table fails (duplicate key), which must roll everything back.
    bad.tables.settings.push({ ...bad.tables.settings[0] })
    await expect(importBackup(db, bad)).rejects.toThrow()
    expect((await db.checkins.toCollection().primaryKeys()).sort()).toEqual(['2026-11-24', '2026-11-25'])
    expect(await db.areas.count()).toBe(1)
    expect((await db.settings.get('offDays'))?.value).toEqual([0])
  })

  it('keeps Phase 1 test answers out of backups and keeps them on import', async () => {
    await seed(db)
    await db.settings.put({ key: 'lab:results', value: { bgKeptPlaying: 'yes' } })
    const backup = await exportBackup(db)
    expect(backup.tables.settings.map((r) => r.key)).toEqual(['offDays'])

    // A backup that somehow contains lab rows must not overwrite the phone's.
    backup.tables.settings.push({ key: 'lab:results', value: { bgKeptPlaying: 'no' } })
    await importBackup(db, backup)
    expect((await db.settings.get('lab:results'))?.value).toEqual({ bgKeptPlaying: 'yes' })
    expect((await db.settings.get('offDays'))?.value).toEqual([0])
  })

  it('backs up every table except generated audio', () => {
    const names = db.tables.map((t) => t.name).filter((n) => n !== 'audio')
    expect(names.sort()).toEqual([...BACKUP_TABLES].sort())
  })

  it('counts current data and spots imports that would lose data', async () => {
    await seed(db)
    const now = await currentCounts(db)
    expect(now.checkins).toBe(2)
    const backup = await exportBackup(db)
    expect(importLosesData(now, backupCounts(backup))).toBe(false)
    backup.tables.checkins.pop()
    expect(importLosesData(now, backupCounts(backup))).toBe(true)
  })

  it('rejects files that are not backups, with a plain-English reason', () => {
    expect(parseBackup('not json')).toEqual({ ok: false, error: "This file isn't a backup (it isn't valid JSON)." })
    expect(validateBackup({ hello: 1 })).toMatchObject({ ok: false, error: "This file isn't a D2D Trainer backup." })
    expect(validateBackup({ app: 'd2d-trainer', format: 99, tables: {} })).toMatchObject({ ok: false, error: expect.stringContaining('newer version') })
    expect(validateBackup({ app: 'd2d-trainer', format: 1 })).toMatchObject({ ok: false })
    expect(validateBackup({ app: 'd2d-trainer', format: 1, tables: { checkins: {} } })).toMatchObject({ ok: false, error: expect.stringContaining('checkins') })
    expect(validateBackup({ app: 'd2d-trainer', format: 1, tables: { checkins: [{ date: '2026-02-30' }] } })).toMatchObject({ ok: false, error: expect.stringContaining('#1') })
  })

  it('treats missing tables as empty', () => {
    const r = validateBackup({ app: 'd2d-trainer', format: 1, exportedAt: 'x', tables: { checkins: [] } })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.backup.tables.areas).toEqual([])
  })
})
