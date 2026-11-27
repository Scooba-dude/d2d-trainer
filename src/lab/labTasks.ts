// The work behind the Phase 1 phone tests. Kept apart from the screen so the
// same pieces (MP3 encoding, Kokoro worker) can be reused in Phase 5.
import type { KokoroDevice, KokoroDtype, KokoroMessage, KokoroRequest } from '../workers/kokoro.worker'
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

export type EngineId = 'standard' | 'standard2' | 'fastHalf' | 'fast'

export interface Engine {
  id: EngineId
  label: string
  device: KokoroDevice
  dtype: KokoroDtype
  downloadMB: number
  /** How many copies of the voice engine share the work (each on its own processor core). */
  workers: 1 | 2
  /** What the phone needs for this engine to run at all. */
  needs: 'nothing' | 'webgpu' | 'webgpu-f16'
}

export const ENGINES: Record<EngineId, Engine> = {
  standard: { id: 'standard', label: 'Standard', device: 'wasm', dtype: 'q8', downloadMB: 92, workers: 1, needs: 'nothing' },
  standard2: { id: 'standard2', label: 'Standard x2', device: 'wasm', dtype: 'q8', downloadMB: 92, workers: 2, needs: 'nothing' },
  fastHalf: { id: 'fastHalf', label: 'Fast, half size', device: 'webgpu', dtype: 'fp16', downloadMB: 163, workers: 1, needs: 'webgpu-f16' },
  fast: { id: 'fast', label: 'Fast, full size', device: 'webgpu', dtype: 'fp32', downloadMB: 326, workers: 1, needs: 'webgpu' },
}

/** The order to run the tests in (and to list results). */
export const ENGINE_ORDER: EngineId[] = ['standard', 'standard2', 'fastHalf', 'fast']

/** Bump when SAMPLE_TEXT changes, so older results are labelled as such. */
export const SAMPLE_VERSION = 2

/** About 80 seconds of speech, in the style of a door approach. */
export const SAMPLE_TEXT = [
  "Hi there, my name is Alex, and I'm working with a few of your neighbors on the street today.",
  "We've been helping families feel safer at home with smart cameras, door locks, and professional monitoring.",
  "Most of your neighbors had a couple of quick questions, so I'll keep this short.",
  "Do you have anything protecting the home right now, or is that something you've been meaning to look into?",
  'It only takes a few minutes to see if it makes sense for you.',
  "I totally understand that you're busy, and I'm not here to take up your whole afternoon.",
  "The main thing people tell us is that they want to know who's at the door, even when they're at work.",
  'With the doorbell camera, you can see and talk to anyone on your porch right from your phone.',
  "If a package shows up while you're away, you'll know the moment it arrives.",
  'A lot of folks on this street also like being able to lock the front door from bed.',
  'And if something ever does happen, a real person is watching the system around the clock.',
  'Most families find the monthly cost is less than what they spend on streaming services.',
  "I'm not asking you to decide anything today, just to take a quick look.",
  "Would it be easier if I came back this evening when everyone's home?",
  'Either way, thanks for opening the door, and have a great rest of your day.',
].join(' ')

/** Number of sentences in SAMPLE_TEXT (for the progress bar). */
export const SAMPLE_SENTENCES = 15

export type KokoroStage =
  | { stage: 'downloading'; loadedBytes: number; totalBytes: number }
  | { stage: 'saving' }
  | { stage: 'loading'; engineNo: number; engines: number }
  | { stage: 'warming'; engineNo: number; engines: number }
  | { stage: 'generating'; sentence: number; of: number }
  | { stage: 'encoding' }

/** Megabytes as phones and the download sizes count them (1 MB = 1,000,000 bytes). */
export const mb = (b: number) => Math.round(b / 1e6)

/** "while …" words for a stage, used when a test stops unexpectedly. */
export function describeStage(s: KokoroStage): string {
  switch (s.stage) {
    case 'downloading':
      return s.loadedBytes > 0 ? `while downloading the voice (${mb(s.loadedBytes)} of ${mb(s.totalBytes)} MB)` : 'while getting the voice ready'
    case 'saving':
      return 'while saving the voice to the phone (download finished)'
    case 'loading':
      return s.engines > 1
        ? `while loading voice engine ${s.engineNo} of ${s.engines} into memory (download finished)`
        : 'while loading the voice into memory (download finished)'
    case 'warming':
      return s.engines > 1 ? `while warming up voice engine ${s.engineNo} of ${s.engines}` : 'while warming up the voice'
    case 'generating':
      return `while making speech (${s.sentence} of ${s.of} sentences done)`
    case 'encoding':
      return 'while saving the MP3'
  }
}

export interface KokoroResult {
  engine: EngineId
  /** Loading the model into memory, for every engine copy (download not included). */
  loadMs: number
  /** One short untimed sentence after loading (first-run setup). */
  warmupMs: number
  genMs: number
  audioSec: number
  mp3Ms: number
  mp3Bytes: number
  /** Seconds of speech made per second of waiting. Above 1 = faster than real time. */
  speed: number
  sentences: number
  /** Sentences that came out broken and were made again. */
  retried: number
  /** Sentences still broken after that (silent in the sample). */
  broken: number
  /** Sentences where the voice went silent partway through. */
  cutOff: number
  sample: number
  blob: Blob
}

export class KokoroTestError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

const aborted = () => new KokoroTestError('Stopped.', 'ABORTED')

/** One voice-engine worker, with a simple "send this, wait for that" call. */
function openWorker(signal: AbortSignal) {
  const worker = new Worker(new URL('../workers/kokoro.worker.ts', import.meta.url), { type: 'module' })
  const onAbort = () => worker.terminate()
  signal.addEventListener('abort', onAbort, { once: true })

  const call = <T extends KokoroMessage['type']>(req: KokoroRequest, until: T, onEvent?: (m: KokoroMessage) => void) =>
    new Promise<Extract<KokoroMessage, { type: T }>>((resolve, reject) => {
      if (signal.aborted) return reject(aborted())
      const abort = () => reject(aborted())
      signal.addEventListener('abort', abort, { once: true })
      const settle = () => signal.removeEventListener('abort', abort)
      worker.onmessage = (e: MessageEvent<KokoroMessage>) => {
        const m = e.data
        if (m.type === 'error') {
          settle()
          reject(new KokoroTestError(m.message, m.code))
        } else if (m.type === until) {
          settle()
          resolve(m as Extract<KokoroMessage, { type: T }>)
        } else onEvent?.(m)
      }
      worker.onerror = (e) => {
        settle()
        reject(new KokoroTestError(e.message || 'The voice engine stopped unexpectedly.', 'WORKER'))
      }
      worker.postMessage(req)
    })

  return {
    call,
    terminate() {
      signal.removeEventListener('abort', onAbort)
      worker.terminate()
    },
  }
}

type EngineWorker = ReturnType<typeof openWorker>

function joinAudio(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let off = 0
  for (const p of parts) {
    out.set(p, off)
    off += p.length
  }
  return out
}

/** Two engines share the sentences: whichever finishes first takes the next one. */
async function generateShared(workers: EngineWorker[], onStage: (s: KokoroStage) => void) {
  const { parts } = await workers[0].call({ type: 'split', text: SAMPLE_TEXT }, 'split')
  const audio: Float32Array[] = new Array(parts.length)
  let next = 0
  let done = 0
  let retried = 0
  let broken = 0
  let cutOff = 0
  let sampleRate = 24000
  const t0 = performance.now()
  await Promise.all(
    workers.map(async (w) => {
      while (next < parts.length) {
        const i = next++
        const g = await w.call({ type: 'generate', text: parts[i], voice: 'af_heart' }, 'generated')
        audio[i] = g.samples
        sampleRate = g.sampleRate
        retried += g.retried
        broken += g.broken
        cutOff += g.cutOff
        onStage({ stage: 'generating', sentence: ++done, of: parts.length })
      }
    }),
  )
  return { samples: joinAudio(audio), sampleRate, ms: performance.now() - t0, retried, broken, cutOff, sentences: parts.length }
}

export async function runKokoroTest(engine: Engine, onStage: (s: KokoroStage) => void, signal: AbortSignal): Promise<KokoroResult> {
  if (signal.aborted) throw aborted()
  const expected = engine.downloadMB * 1e6

  // 1. Download the model (first time only) in a worker that is then closed,
  //    so none of the download's memory is still around while the model loads.
  onStage({ stage: 'downloading', loadedBytes: 0, totalBytes: expected })
  const dl = openWorker(signal)
  try {
    await dl.call({ type: 'download', dtype: engine.dtype }, 'downloaded', (m) => {
      if (m.type === 'downloading') onStage({ stage: 'downloading', loadedBytes: m.loaded, totalBytes: m.total || expected })
      else if (m.type === 'saving') onStage({ stage: 'saving' })
    })
  } finally {
    dl.terminate()
  }

  // 2. Load each engine copy, one after the other (starting two at once is
  //    both a memory spike and a known Safari problem).
  const workers: EngineWorker[] = []
  try {
    let loadMs = 0
    let warmupMs = 0
    for (let n = 1; n <= engine.workers; n++) {
      onStage({ stage: 'loading', engineNo: n, engines: engine.workers })
      const w = openWorker(signal)
      workers.push(w)
      const loaded = await w.call({ type: 'load', device: engine.device, dtype: engine.dtype, voice: 'af_heart' }, 'loaded', (m) => {
        if (m.type === 'warming') onStage({ stage: 'warming', engineNo: n, engines: engine.workers })
      })
      loadMs += loaded.ms
      warmupMs += loaded.warmupMs
    }

    // 3. Make the sample speech and time it.
    onStage({ stage: 'generating', sentence: 0, of: SAMPLE_SENTENCES })
    const gen =
      workers.length === 1
        ? await workers[0]
            .call({ type: 'generate', text: SAMPLE_TEXT, voice: 'af_heart' }, 'generated', (m) => {
              if (m.type === 'sentence') onStage({ stage: 'generating', sentence: m.index, of: SAMPLE_SENTENCES })
            })
            .then((g) => ({ ...g, sentences: SAMPLE_SENTENCES }))
        : await generateShared(workers, onStage)
    for (const w of workers) w.terminate()

    const audioSec = gen.samples.length / gen.sampleRate
    onStage({ stage: 'encoding' })
    const mp3 = await encodeMp3(gen.samples, gen.sampleRate, 64)
    return {
      engine: engine.id,
      loadMs,
      warmupMs,
      genMs: gen.ms,
      audioSec,
      mp3Ms: mp3.ms,
      mp3Bytes: mp3.blob.size,
      speed: audioSec / (gen.ms / 1000),
      sentences: gen.sentences,
      retried: gen.retried,
      broken: gen.broken,
      cutOff: gen.cutOff,
      sample: SAMPLE_VERSION,
      blob: mp3.blob,
    }
  } finally {
    for (const w of workers) w.terminate()
  }
}

export function friendlyKokoroError(err: unknown): string {
  const e = err as KokoroTestError
  const msg = String(e?.message ?? err)
  if (e?.code === 'NO_WEBGPU') return "This phone can't use the graphics chip from a web app. Use the Standard test instead."
  if (/does not support fp16/i.test(msg)) return "This phone's graphics chip can't run the half-size voice."
  if (/not enough storage|quota/i.test(msg)) return 'Not enough free storage on the phone to save the voice. Free up some space and try again.'
  if (/fetch|network|Failed to load|NetworkError|Load failed/i.test(msg))
    return "The voice couldn't download. Check your internet connection (Wi-Fi is best) and try again."
  if (/memory|alloc|OOM/i.test(msg)) return 'The phone ran out of memory while running the voice.'
  if (/webgpu|adapter|GPU/i.test(msg)) return "The graphics chip couldn't run the voice. Use the Standard test instead."
  return 'The voice test failed.'
}
