// Runs the Kokoro voice model in the background so the screen never freezes.
// The model (~92 MB or ~326 MB) is downloaded once and kept in the phone's
// cache by the library; the engine files and voice come from this app itself.
import { KokoroTTS, TextSplitterStream, env } from 'kokoro-js'

export const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX'

export type KokoroDevice = 'wasm' | 'webgpu'
export type KokoroDtype = 'q8' | 'fp32'

export type KokoroRequest =
  | { type: 'load'; device: KokoroDevice; dtype: KokoroDtype; voice: string }
  | { type: 'generate'; text: string; voice: string; speed?: number }

export interface KokoroProgress {
  status: string
  file?: string
  loaded?: number
  total?: number
}

export type KokoroMessage =
  | { type: 'progress'; p: KokoroProgress }
  | { type: 'warming' }
  | { type: 'loaded'; ms: number; warmupMs: number }
  | { type: 'sentence'; index: number; text: string }
  | { type: 'generated'; samples: Float32Array; sampleRate: number; ms: number }
  | { type: 'error'; message: string; code?: 'NO_WEBGPU' | 'NOT_LOADED' }

const BASE_URL = new URL(import.meta.env.BASE_URL, self.location.origin).href
env.wasmPaths = new URL(`ort/${__ORT_DIR__}/`, BASE_URL).href

// Each voice file is 510 style vectors of 256 floats.
const VOICE_BYTES = 510 * 256 * 4
const VOICE_CACHE = 'kokoro-voices'
const voiceUrl = (v: string) => `https://huggingface.co/${KOKORO_MODEL_ID}/resolve/main/voices/${v}.bin`

/**
 * kokoro-js reads voices from a cache keyed by their Hugging Face URL and
 * would otherwise download them (caching even an error page). Fill that cache
 * from this app's own copy so the voice works offline and can't get stuck.
 */
async function ensureVoiceCached(voice: string): Promise<void> {
  let cache: Cache
  try {
    cache = await caches.open(VOICE_CACHE)
  } catch {
    return // No Cache API: kokoro-js will download it.
  }
  const key = voiceUrl(voice)
  const hit = await cache.match(key)
  if (hit && (await hit.clone().arrayBuffer()).byteLength === VOICE_BYTES) return
  if (hit) await cache.delete(key)
  try {
    const res = await fetch(new URL(`voices/${voice}.bin`, BASE_URL))
    if (!res.ok) return
    const buf = await res.arrayBuffer()
    if (buf.byteLength !== VOICE_BYTES) return
    await cache.put(key, new Response(buf, { headers: { 'Content-Type': 'application/octet-stream' } }))
  } catch {
    // Offline and not cached: kokoro-js will report the download error.
  }
}

let tts: KokoroTTS | null = null

const post = (m: KokoroMessage, transfer: Transferable[] = []) => self.postMessage(m, { transfer })

async function generateAll(text: string, voice: string, speed: number, onSentence?: (i: number, t: string) => void) {
  if (!tts) throw new Error('not loaded')
  // Split into sentences: the model handles about 500 sounds at a time.
  const splitter = new TextSplitterStream()
  splitter.push(text)
  splitter.close()
  const parts: Float32Array[] = []
  let rate = 24000
  let i = 0
  for await (const chunk of tts.stream(splitter, { voice: voice as 'af_heart', speed })) {
    parts.push(chunk.audio.audio as Float32Array)
    rate = chunk.audio.sampling_rate
    onSentence?.(++i, chunk.text)
  }
  const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let off = 0
  for (const p of parts) {
    samples.set(p, off)
    off += p.length
  }
  return { samples, rate }
}

self.onmessage = async (e: MessageEvent<KokoroRequest>) => {
  const m = e.data
  try {
    if (m.type === 'load') {
      if (m.device === 'webgpu' && !('gpu' in self.navigator)) {
        post({ type: 'error', code: 'NO_WEBGPU', message: 'The graphics-chip engine (WebGPU) is not available on this phone.' })
        return
      }
      const t0 = performance.now()
      await ensureVoiceCached(m.voice)
      tts = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
        dtype: m.dtype,
        device: m.device,
        progress_callback: (p: unknown) => {
          const q = p as KokoroProgress
          post({ type: 'progress', p: { status: q.status, file: q.file, loaded: q.loaded, total: q.total } })
        },
      })
      const loadMs = performance.now() - t0
      // One short untimed sentence: the first run of a model is always slower
      // (setup, shader compiling), which would make the speed look worse than it is.
      post({ type: 'warming' })
      const w0 = performance.now()
      await generateAll('Hello there.', m.voice, 1)
      post({ type: 'loaded', ms: loadMs, warmupMs: performance.now() - w0 })
      return
    }

    if (m.type === 'generate') {
      if (!tts) {
        post({ type: 'error', code: 'NOT_LOADED', message: 'The voice is not loaded yet.' })
        return
      }
      await ensureVoiceCached(m.voice)
      const t0 = performance.now()
      const { samples, rate } = await generateAll(m.text, m.voice, m.speed ?? 1, (index, text) =>
        post({ type: 'sentence', index, text }),
      )
      post({ type: 'generated', samples, sampleRate: rate, ms: performance.now() - t0 }, [samples.buffer])
    }
  } catch (err) {
    post({ type: 'error', message: (err as Error)?.message ?? String(err) })
  }
}
