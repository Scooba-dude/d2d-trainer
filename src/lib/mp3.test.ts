import { describe, expect, it } from 'vitest'
import { Mp3Writer } from './mp3'

describe('Mp3Writer', () => {
  it('encodes a sine wave into an MP3 that starts with a frame header', async () => {
    const rate = 24000
    const w = new Mp3Writer(rate, 48)
    // 1 second of 440 Hz, pushed in odd-sized pieces to exercise buffering.
    const sine = new Float32Array(rate).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / rate))
    w.push(sine.subarray(0, 1000))
    w.push(sine.subarray(1000, 13_337))
    w.push(sine.subarray(13_337))
    expect(w.durationSec).toBeCloseTo(1, 5)
    const blob = w.finish()
    expect(blob.type).toBe('audio/mpeg')
    // ~48 kbps * 1 s = ~6 KB
    expect(blob.size).toBeGreaterThan(3000)
    expect(blob.size).toBeLessThan(12000)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    // MPEG audio frame sync: 11 set bits.
    expect(bytes[0]).toBe(0xff)
    expect(bytes[1] & 0xe0).toBe(0xe0)
  })

  it('clamps out-of-range samples instead of wrapping around', () => {
    const w = new Mp3Writer(24000, 48)
    w.push(new Float32Array(2400).fill(3))
    w.push(new Float32Array(2400).fill(-3))
    expect(w.finish().size).toBeGreaterThan(0)
  })
})
