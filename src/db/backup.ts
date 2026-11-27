// Backup export/import. The backup is one JSON file holding every table except
// generated audio (which is large and can be regenerated from the track text).
import type { AppDB } from './db'
import { isDateKey } from '../lib/dates'

export const BACKUP_APP = 'd2d-trainer'
export const BACKUP_FORMAT = 1

export const BACKUP_TABLES = ['checkins', 'areas', 'items', 'reviews', 'sessions', 'tracks', 'listens', 'settings'] as const
export type BackupTable = (typeof BACKUP_TABLES)[number]

/**
 * Audio and settings whose key starts with this belong to the Phase 1 phone
 * tests, not to your data: they are left out of backups and kept on import.
 */
export const LAB_PREFIX = 'lab:'
const isLabKey = (k: unknown) => String(k).startsWith(LAB_PREFIX)

export interface BackupFile {
  app: typeof BACKUP_APP
  format: number
  exportedAt: string
  tables: Record<BackupTable, Record<string, unknown>[]>
}

export async function exportBackup(db: AppDB, now: Date = new Date()): Promise<BackupFile> {
  const tables = {} as BackupFile['tables']
  await db.transaction('r', BACKUP_TABLES.map((t) => db.table(t)), async () => {
    for (const t of BACKUP_TABLES) tables[t] = await db.table(t).toArray()
    tables.settings = tables.settings.filter((r) => !isLabKey(r.key))
  })
  return { app: BACKUP_APP, format: BACKUP_FORMAT, exportedAt: now.toISOString(), tables }
}

export function backupToBlob(backup: BackupFile): Blob {
  return new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' })
}

export function backupFilename(dateKey: string): string {
  return `d2d-trainer-backup-${dateKey}.json`
}

type Validation = { ok: true; backup: BackupFile } | { ok: false; error: string }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0

/** Checks that each row has a valid primary key, so a bad file can't half-import. */
const ROW_CHECKS: Record<BackupTable, (r: Record<string, unknown>) => boolean> = {
  checkins: (r) => isDateKey(r.date),
  areas: (r) => isStr(r.id) && typeof r.name === 'string',
  items: (r) => isStr(r.id) && isStr(r.areaId) && (r.kind === 'line' || r.kind === 'drill'),
  reviews: (r) => isStr(r.itemId) && isDateKey(r.date),
  sessions: (r) => isStr(r.id) && isDateKey(r.date),
  tracks: (r) => isStr(r.id) && typeof r.text === 'string',
  listens: (r) => isDateKey(r.date) && typeof r.seconds === 'number',
  settings: (r) => isStr(r.key),
}

/** Parses and checks a backup file's text. Never throws. */
export function parseBackup(text: string): Validation {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: "This file isn't a backup (it isn't valid JSON)." }
  }
  return validateBackup(data)
}

export function validateBackup(data: unknown): Validation {
  if (!isObj(data) || data.app !== BACKUP_APP) {
    return { ok: false, error: "This file isn't a D2D Trainer backup." }
  }
  if (typeof data.format !== 'number' || data.format < 1) {
    return { ok: false, error: 'This backup file is damaged (missing format number).' }
  }
  if (data.format > BACKUP_FORMAT) {
    return { ok: false, error: 'This backup was made by a newer version of the app. Update the app first, then import it.' }
  }
  if (!isObj(data.tables)) {
    return { ok: false, error: 'This backup file is damaged (no data found).' }
  }
  const tables = {} as BackupFile['tables']
  for (const t of BACKUP_TABLES) {
    const rows = data.tables[t]
    if (rows === undefined) {
      tables[t] = []
      continue
    }
    if (!Array.isArray(rows)) return { ok: false, error: `This backup file is damaged (${t} is not a list).` }
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      if (!isObj(r) || !ROW_CHECKS[t](r)) {
        return { ok: false, error: `This backup file is damaged (bad entry #${i + 1} in ${t}).` }
      }
    }
    tables[t] = rows as Record<string, unknown>[]
  }
  return {
    ok: true,
    backup: { app: BACKUP_APP, format: data.format, exportedAt: String(data.exportedAt ?? ''), tables },
  }
}

export type TableCounts = Record<BackupTable, number>

export function backupCounts(b: BackupFile): TableCounts {
  return Object.fromEntries(BACKUP_TABLES.map((t) => [t, b.tables[t].length])) as TableCounts
}

export async function currentCounts(db: AppDB): Promise<TableCounts> {
  const entries = await Promise.all(
    BACKUP_TABLES.map(async (t) => {
      const n = t === 'settings' ? await db.settings.filter((r) => !isLabKey(r.key)).count() : await db.table(t).count()
      return [t, n] as const
    }),
  )
  return Object.fromEntries(entries) as TableCounts
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** e.g. "12 check-ins, 3 struggle areas, 40 practice items, 2 tracks" */
export function describeCounts(c: TableCounts): string {
  const parts = [plural(c.checkins, 'check-in'), plural(c.areas, 'struggle area'), plural(c.items, 'practice item'), plural(c.tracks, 'track')]
  if (c.sessions) parts.push(plural(c.sessions, 'routine session'))
  if (c.listens) parts.push(plural(c.listens, 'listening day'))
  return parts.join(', ')
}

export function summarizeBackup(b: BackupFile): string {
  return describeCounts(backupCounts(b))
}

/** True when importing would leave you with less of something than you have now. */
export function importLosesData(current: TableCounts, incoming: TableCounts): boolean {
  return BACKUP_TABLES.some((t) => t !== 'settings' && incoming[t] < current[t])
}

/**
 * Replaces ALL current data with the backup's data, in one transaction:
 * if anything fails, nothing changes. Generated audio for tracks that no
 * longer exist is removed; test audio is kept.
 */
export async function importBackup(db: AppDB, backup: BackupFile): Promise<void> {
  const tableObjs = [...BACKUP_TABLES.map((t) => db.table(t)), db.audio]
  await db.transaction('rw', tableObjs, async () => {
    for (const t of BACKUP_TABLES) {
      const table = db.table(t)
      let rows = backup.tables[t]
      if (t === 'settings') {
        await db.settings.filter((r) => !isLabKey(r.key)).delete()
        rows = rows.filter((r) => !isLabKey(r.key))
      } else {
        await table.clear()
      }
      if (rows.length) await table.bulkAdd(rows)
    }
    const trackIds = new Set(backup.tables.tracks.map((r) => String(r.id)))
    const audioKeys = (await db.audio.toCollection().primaryKeys()) as string[]
    const orphans = audioKeys.filter((k) => !isLabKey(k) && !trackIds.has(k))
    if (orphans.length) await db.audio.bulkDelete(orphans)
  })
}
