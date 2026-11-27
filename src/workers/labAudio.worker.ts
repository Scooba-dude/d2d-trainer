// Builds the 10-minute "screen locked" test track: a spoken check-in every
// minute plus a soft chime every 15 seconds, encoded to MP3 a second at a time.
import { Mp3Writer } from '../lib/mp3'

export interface LabAudioRequest {
  durationSec: number
  sampleRate: number
  markers: { atSec: number; samples: Float32Array }[]
}

export type LabAudioMessage =
  | { type: 'progress'; fraction: number }
  | { type: 'done'; blob: Blob; durationSec: number }
  | { type: 'error'; message: string }

const post = (m: LabAudioMessage) => self.postMessage(m)

self.onmessage = (e: MessageEvent<LabAudioRequest>) => {
  try {
    const { durationSec, sampleRate: rate, markers } = e.data
    const total = Math.round(durationSec * rate)
    const writer = new Mp3Writer(rate, 48)
    const buf = new Float32Array(rate)
    const CHIME_LEN = 0.7

    for (let start = 0; start < total; start += rate) {
      const n = Math.min(rate, total - start)
      buf.fill(0)
      for (let i = 0; i < n; i++) {
        const t = (start + i) / rate
        const inMinute = t % 60
        // Chimes at :15, :30 and :45 of every minute (the minute mark has speech).
        const sinceChime = inMinute % 15
        if (inMinute >= 15 && sinceChime < CHIME_LEN && t < durationSec - 5) {
          const env = Math.exp(-sinceChime * 7)
          const f = sinceChime < 0.18 ? 784 : 1047 // two-note "ding-dong"
          buf[i] = 0.18 * env * Math.sin(2 * Math.PI * f * sinceChime)
        }
      }
      for (const m of markers) {
        const mStart = Math.round(m.atSec * rate)
        const from = Math.max(start, mStart)
        const to = Math.min(start + n, mStart + m.samples.length)
        for (let s = from; s < to; s++) buf[s - start] += m.samples[s - mStart]
      }
      writer.push(buf.subarray(0, n))
      if ((start / rate) % 15 === 0) post({ type: 'progress', fraction: start / total })
    }
    post({ type: 'done', blob: writer.finish(), durationSec })
  } catch (err) {
    post({ type: 'error', message: (err as Error)?.message ?? String(err) })
  }
}
