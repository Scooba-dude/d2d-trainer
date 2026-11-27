// Turns raw audio samples into an MP3 file, a chunk at a time, so long tracks
// never need the whole recording in memory at once. Used inside Web Workers.
import { Mp3Encoder } from '@breezystack/lamejs'

const FRAME = 1152

export class Mp3Writer {
  private enc: Mp3Encoder
  private parts: Uint8Array[] = []
  private pending = new Int16Array(FRAME)
  private pendingLen = 0
  private totalSamples = 0
  readonly sampleRate: number

  constructor(sampleRate: number, kbps = 64) {
    this.sampleRate = sampleRate
    this.enc = new Mp3Encoder(1, sampleRate, kbps)
  }

  /** Add mono samples in the -1..1 range. */
  push(samples: Float32Array): void {
    this.totalSamples += samples.length
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]))
      this.pending[this.pendingLen++] = s < 0 ? s * 0x8000 : s * 0x7fff
      if (this.pendingLen === FRAME) this.flushPending()
    }
  }

  private flushPending(): void {
    if (this.pendingLen === 0) return
    const out = this.enc.encodeBuffer(this.pending.subarray(0, this.pendingLen))
    if (out.length) this.parts.push(new Uint8Array(out))
    this.pending = new Int16Array(FRAME)
    this.pendingLen = 0
  }

  get durationSec(): number {
    return this.totalSamples / this.sampleRate
  }

  finish(): Blob {
    this.flushPending()
    const tail = this.enc.flush()
    if (tail.length) this.parts.push(new Uint8Array(tail))
    return new Blob(this.parts as BlobPart[], { type: 'audio/mpeg' })
  }
}
