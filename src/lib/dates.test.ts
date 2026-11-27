import { describe, expect, it } from 'vitest'
import { addDays, daysBetween, fromDateKey, isDateKey, toDateKey, weekday } from './dates'

describe('date keys', () => {
  it('formats local dates with zero padding', () => {
    expect(toDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(toDateKey(new Date(2026, 10, 26, 0, 0))).toBe('2026-11-26')
  })

  it('round-trips through fromDateKey', () => {
    expect(toDateKey(fromDateKey('2024-02-29'))).toBe('2024-02-29')
  })

  it('validates keys, including impossible dates', () => {
    expect(isDateKey('2026-11-26')).toBe(true)
    expect(isDateKey('2025-02-29')).toBe(false)
    expect(isDateKey('2026-13-01')).toBe(false)
    expect(isDateKey('2026-1-01')).toBe(false)
    expect(isDateKey(20261126)).toBe(false)
    expect(isDateKey(undefined)).toBe(false)
  })

  it('adds days across month, year and leap boundaries', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-01-01', 30)).toBe('2026-01-31')
  })

  it('adds days across daylight-saving changes (US dates)', () => {
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08')
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09')
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01')
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02')
  })

  it('counts days between keys', () => {
    expect(daysBetween('2026-11-26', '2026-11-26')).toBe(0)
    expect(daysBetween('2026-11-26', '2026-12-26')).toBe(30)
    expect(daysBetween('2026-03-01', '2026-03-15')).toBe(14)
    expect(daysBetween('2026-12-01', '2026-11-30')).toBe(-1)
  })

  it('knows the weekday', () => {
    expect(weekday('2026-11-26')).toBe(4) // Thursday
    expect(weekday('2026-11-29')).toBe(0) // Sunday
  })
})
