// The app's on-phone database (IndexedDB via Dexie). Everything lives here;
// nothing is sent anywhere. Tables for later phases are declared now so the
// backup format stays the same as features are added.
import Dexie, { type EntityTable, type Table } from 'dexie'
import type { DateKey } from '../lib/dates'

export interface CheckIn {
  date: DateKey
  doors: number
  sales: number
  housesEntered: number
  scriptsGiven: number
  updatedAt: number
}

export type AreaType = 'Script' | 'Transitions' | 'Rebuttals' | 'Other'

export interface StruggleArea {
  id: string
  name: string
  type: AreaType
  text: string
  createdAt: number
  updatedAt: number
}

export interface PracticeItem {
  id: string
  areaId: string
  kind: 'line' | 'drill'
  order: number
  /** For lines: the line to memorize. */
  text?: string
  /** For drills: what the homeowner says / the situation. */
  prompt?: string
  /** For drills: the exact response. */
  response?: string
  /** Leitner box 0..5 */
  box: number
  /** Next due date; null until first introduced in a session. */
  due: DateKey | null
  missCount: number
  lastReviewed?: DateKey
  createdAt: number
}

export interface Review {
  id?: number
  itemId: string
  areaId: string
  date: DateKey
  at: number
  correct: boolean
  stage?: number
}

export interface RoutineSession {
  id: string
  date: DateKey
  startedAt: number
  completedAt?: number
  focusAreaId?: string
  correct: number
  missed: number
}

export interface Track {
  id: string
  title: string
  text: string
  order: number
  voice: string
  sourceAreaId?: string
  createdAt: number
  updatedAt: number
}

/** Generated audio. Not included in backups (it can be regenerated). */
export interface TrackAudio {
  trackId: string
  textHash: string
  voice: string
  blob: Blob
  durationSec: number
  createdAt: number
}

export interface ListenDay {
  date: DateKey
  seconds: number
}

export interface Setting {
  key: string
  value: unknown
}

export class AppDB extends Dexie {
  // Plain Table types make the key required on add/put. Only reviews has an auto-numbered key.
  checkins!: Table<CheckIn, DateKey>
  areas!: Table<StruggleArea, string>
  items!: Table<PracticeItem, string>
  reviews!: EntityTable<Review, 'id'>
  sessions!: Table<RoutineSession, string>
  tracks!: Table<Track, string>
  audio!: Table<TrackAudio, string>
  listens!: Table<ListenDay, DateKey>
  settings!: Table<Setting, string>

  constructor(name = 'd2d-trainer') {
    super(name)
    this.version(1).stores({
      checkins: '&date',
      areas: '&id, name',
      items: '&id, areaId, kind, due',
      reviews: '++id, itemId, areaId, date',
      sessions: '&id, date',
      tracks: '&id, order',
      audio: '&trackId',
      listens: '&date',
      settings: '&key',
    })
  }
}

export const db = new AppDB()

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.get(key)
  return row ? (row.value as T) : fallback
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value })
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
