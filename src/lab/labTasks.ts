// The work behind the Phase 1 phone tests. Kept apart from the screen so the
// same pieces (MP3 encoding, Kokoro worker) can be reused in Phase 5.
import type { KokoroDevice, KokoroDtype, KokoroMessage, KokoroProgress, KokoroRequest } from '../workers/kokoro.worker'
import type { LabAudioMessage, LabAudioRequest } from '../workers/labAudio.worker'
import type { Mp3Message, Mp3Request } from '../workers/mp3.worker'

export const LAB_BG_ID = 'lab:background'
export const LAB_KOKORO_ID = 'lab:kokoro'
/** Bump when the test track changes, so phones remake it. */
export const LAB_BG_VERSION = 'v2'
const RATE = 24000

/** Loads the spoken minute markers and decodes them to raw 24 kHz samples. */
async function loadMarkers(): Promise<LabAudioRequest['markers']> {
  const ctx = new OfflineAudioContext(1, 1, RATE)
  const names = Array.from({ length: 11 }, (_, i) => `m${String(i).padStart(2, '0')}`)
  const decoded = await Promise.all(
    names.map(async (n) => {
      const res = await fetch(`${import.meta.env.BASE_URL}lab/${n}.mp3`)
      if (!res.ok) throw new Error(`Couldn't load test sound ${n} (${res.status}).`)
      const buf = await ctx.decodeAudioData(await res.arrayBuffer())
      const samples = buf.getChannelData(0).slice()
      // The Mac voice is recorded quietly: raise it so the loudest point is at 90%.
      let peak = 0
      for (const s of samples) peak = Math.max(peak, Math.abs(s))
      if (peak > 0) {
        const gain = 0.9 / peak
        for (let i = 0; i < samples.length; i++) samples[i] *= gain
      }
      return samples
    }),
  )
  const DURATION = 600
  return decoded.map((samples, i) => ({
    samples,
    // Intro at the start, "Minute N" at each minute, the closing line just before 10:00.
    atSec: i === 0 ? 0.5 : i === 10 ? DURATION - samples.length / RATE - 1 : i * 60,
  }))
}

export async function makeBackgroundTestAudio(onProgress: (f: number) => void): Promise<{ blob: Blob; durationSec: number }> {
  const markers = await loadMarkers()
  const worker = new Worker(new URL('../workers/labAudio.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<LabAudioMessage>) => {
        const m = e.data
        if (m.type === 'progress') onProgress(m.fraction)
        else if (m.type === 'done') resolve({ blob: m.blob, durationSec: m.durationSec })
        else reject(new Error(m.message))
      }
      worker.onerror = (e) => reject(new Error(e.message || 'The audio maker stopped unexpectedly.'))
      const req: LabAudioRequest = { durationSec: 600, sampleRate: RATE, markers }
      worker.postMessage(req, markers.map((m) => m.samples.buffer))
    })
  } finally {
    worker.terminate()
  }
}

export function encodeMp3(samples: Float32Array, sampleRate: number, kbps = 64): Promise<{ blob: Blob; ms: number }> {
  const worker = new Worker(new URL('../workers/mp3.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<{ blob: Blob; ms: number }>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<Mp3Message>) => {
      const m = e.data
      if (m.type === 'done') resolve({ blob: m.blob, ms: m.ms })
      else reject(new Error(m.message))
    }
    worker.onerror = (e) => reject(new Error(e.message || 'The MP3 encoder stopped unexpectedly.'))
    const req: Mp3Request = { samples, sampleRate, kbps }
    worker.postMessage(req, [samples.buffer])
  }).finally(() => worker.terminate())
}

// ---------------- Kokoro ----------------

export interface Engine {
  id: 'standard' | 'fast'
  label: string
  device: KokoroDevice
  dtype: KokoroDtype
  downloadMB: number
}

export const ENGINES: Record<Engine['id'], Engine> = {
  standard: { id: 'standard', label: 'Standard (processor)', device: 'wasm', dtype: 'q8', downloadMB: 92 },
  fast: { id: 'fast', label: 'Fast (graphics chip)', device: 'webgpu', dtype: 'fp32', downloadMB: 326 },
}

/** About 30 seconds of speech, in the style of a door approach. */
export const SAMPLE_TEXT =
  "Hi there, my name is Alex, and I'm working with a few of your neighbors on the street today. " +
  "We've been helping families feel safer at home with smart cameras, door locks, and professional monitoring. " +
  "Most of your neighbors had a couple of quick questions, so I'll keep this short. " +
  "Do you have anything protecting the home right now, or is that something you've been meaning to look into? " +
  'It only takes a few minutes to see if it makes sense for you.'

/** Number of sentences in SAMPLE_TEXT (for the progress bar). */
export const SAMPLE_SENTENCES = 5

export type KokoroStage =
  | { stage: 'downloading'; loadedBytes: number; totalBytes: number }
  | { stage: 'loading' }
  | { stage: 'warming' }
  | { stage: 'generating'; sentence: number }
  | { stage: 'encoding' }

export interface KokoroResult {
  engine: Engine['id']
  /** Download (first time only) + loading the model into memory. */
  loadMs: number
  /** One short untimed sentence after loading (first-run setup). */
  warmupMs: number
  genMs: number
  audioSec: number
  mp3Ms: number
  mp3Bytes: number
  /** Seconds of speech made per second of waiting. Above 1 = faster than real time. */
  speed: number
  blob: Blob
}

export class KokoroTestError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

/**
 * Tracks download progress across the files the model is made of. Small files
 * (config, tokenizer) arrive first; the big .onnx model file decides when the
 * download is really finished.
 */
function makeProgressTracker(engine: Engine, onStage: (s: KokoroStage) => void) {
  const files = new Map<string, { loaded: number; total: number }>()
  const expected = engine.downloadMB * 1024 * 1024
  let modelDone = false
  return (p: KokoroProgress) => {
    const isModel = !!p.file && /\.onnx$/.test(p.file)
    if (p.status === 'progress' && p.file && p.total) {
      if (modelDone) return
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total })
      let loaded = 0
      let total = 0
      let modelKnown = false
      for (const [name, f] of files) {
        loaded += f.loaded
        total += f.total
        if (/\.onnx$/.test(name)) modelKnown = true
      }
      onStage({ stage: 'downloading', loadedBytes: loaded, totalBytes: modelKnown ? total : Math.max(total, expected) })
    } else if ((p.status === 'done' && isModel) || p.status === 'ready') {
      modelDone = true
      onStage({ stage: 'loading' })
    }
  }
}

export async function runKokoroTest(engine: Engine, onStage: (s: KokoroStage) => void, signal: AbortSignal): Promise<KokoroResult> {
  if (signal.aborted) throw new KokoroTestError('Stopped.', 'ABORTED')
  const worker = new Worker(new URL('../workers/kokoro.worker.ts', import.meta.url), { type: 'module' })
  const onProgress = makeProgressTracker(engine, onStage)
  signal.addEventListener('abort', () => worker.terminate(), { once: true })

  const call = <T extends KokoroMessage['type']>(req: KokoroRequest, until: T) =>
    new Promise<Extract<KokoroMessage, { type: T }>>((resolve, reject) => {
      if (signal.aborted) return reject(new KokoroTestError('Stopped.', 'ABORTED'))
      signal.addEventListener('abort', () => reject(new KokoroTestError('Stopped.', 'ABORTED')), { once: true })
      worker.onmessage = (e: MessageEvent<KokoroMessage>) => {
        const m = e.data
        if (m.type === 'progress') onProgress(m.p)
        else if (m.type === 'warming') onStage({ stage: 'warming' })
        else if (m.type === 'sentence') onStage({ stage: 'generating', sentence: m.index })
        else if (m.type === 'error') reject(new KokoroTestError(m.message, m.code))
        else if (m.type === until) resolve(m as Extract<KokoroMessage, { type: T }>)
      }
      worker.onerror = (e) => reject(new KokoroTestError(e.message || 'The voice engine stopped unexpectedly.', 'WORKER'))
      worker.postMessage(req)
    })

  try {
    onStage({ stage: 'downloading', loadedBytes: 0, totalBytes: engine.downloadMB * 1024 * 1024 })
    const loaded = await call({ type: 'load', device: engine.device, dtype: engine.dtype, voice: 'af_heart' }, 'loaded')
    onStage({ stage: 'generating', sentence: 0 })
    const gen = await call({ type: 'generate', text: SAMPLE_TEXT, voice: 'af_heart' }, 'generated')
    const audioSec = gen.samples.length / gen.sampleRate
    onStage({ stage: 'encoding' })
    const mp3 = await encodeMp3(gen.samples, gen.sampleRate, 64)
    return {
      engine: engine.id,
      loadMs: loaded.ms,
      warmupMs: loaded.warmupMs,
      genMs: gen.ms,
      audioSec,
      mp3Ms: mp3.ms,
      mp3Bytes: mp3.blob.size,
      speed: audioSec / (gen.ms / 1000),
      blob: mp3.blob,
    }
  } finally {
    worker.terminate()
  }
}

export function friendlyKokoroError(err: unknown): string {
  const e = err as KokoroTestError
  const msg = String(e?.message ?? err)
  if (e?.code === 'NO_WEBGPU') return "This phone can't use the graphics chip from a web app. Use the Standard test instead."
  if (/fetch|network|Failed to load|NetworkError|Load failed/i.test(msg))
    return "The voice couldn't download. Check your internet connection (Wi-Fi is best) and try again."
  if (/memory|alloc|OOM/i.test(msg)) return 'The phone ran out of memory while running the voice.'
  if (/webgpu|adapter|GPU/i.test(msg)) return "The graphics chip couldn't run the voice. Use the Standard test instead."
  return 'The voice test failed.'
}
