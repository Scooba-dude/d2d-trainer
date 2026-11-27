// Encodes raw speech samples to MP3 off the main thread so the screen stays responsive.
import { Mp3Writer } from '../lib/mp3'

export interface Mp3Request {
  samples: Float32Array
  sampleRate: number
  kbps: number
}

export type Mp3Message = { type: 'done'; blob: Blob; ms: number } | { type: 'error'; message: string }

self.onmessage = (e: MessageEvent<Mp3Request>) => {
  try {
    const t0 = performance.now()
    const w = new Mp3Writer(e.data.sampleRate, e.data.kbps)
    const s = e.data.samples
    const CHUNK = 1152 * 20
    for (let i = 0; i < s.length; i += CHUNK) w.push(s.subarray(i, i + CHUNK))
    const msg: Mp3Message = { type: 'done', blob: w.finish(), ms: performance.now() - t0 }
    self.postMessage(msg)
  } catch (err) {
    const msg: Mp3Message = { type: 'error', message: (err as Error)?.message ?? String(err) }
    self.postMessage(msg)
  }
}
