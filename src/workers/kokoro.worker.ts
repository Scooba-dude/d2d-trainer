// Runs the Kokoro voice model in the background so the screen never freezes.
// The model is downloaded once into the phone's cache; the engine files and
// voice come from this app itself.
import { KokoroTTS, TextSplitterStream, env } from 'kokoro-js'

export const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX'

export type KokoroDevice = 'wasm' | 'webgpu'
export type KokoroDtype = 'q8' | 'fp16' | 'fp32'

export type KokoroRequest =
  | { type: 'download'; dtype: KokoroDtype }
  | { type: 'load'; device: KokoroDevice; dtype: KokoroDtype; voice: string }
  | { type: 'split'; text: string }
  | { type: 'generate'; text: string; voice: string; speed?: number }

export type KokoroMessage =
  | { type: 'downloading'; loaded: number; total: number }
  | { type: 'saving' }
  | { type: 'downloaded'; fromCache: boolean }
  | { type: 'warming' }
  | { type: 'loaded'; ms: number; warmupMs: number }
  | { type: 'split'; parts: string[] }
  | { type: 'sentence'; index: number; text: string }
  | {
      type: 'generated'
      samples: Float32Array
      sampleRate: number
      ms: number
      /** Sentences that came out broken (NaN) and were made again. */
      retried: number
      /** Sentences still broken after the retry (replaced with silence). */
      broken: number
      /** Sentences that go silent for a long stretch, i.e. the voice cut out partway. */
      cutOff: number
    }
  | { type: 'error'; message: string; code?: 'NO_WEBGPU' | 'NOT_LOADED' }

const BASE_URL = new URL(import.meta.env.BASE_URL, self.location.origin).href
env.wasmPaths = new URL(`ort/${__ORT_DIR__}/`, BASE_URL).href

const post = (m: KokoroMessage, transfer: Transferable[] = []) => self.postMessage(m, { transfer })

// ---------------- Model download ----------------

// The file the library picks for each dtype, and the cache it looks in.
const MODEL_FILE: Record<KokoroDtype, string> = { q8: 'model_quantized.onnx', fp16: 'model_fp16.onnx', fp32: 'model.onnx' }
const MODEL_CACHE = 'transformers-cache'
const modelUrl = (dtype: KokoroDtype) => `https://huggingface.co/${KOKORO_MODEL_ID}/resolve/main/onnx/${MODEL_FILE[dtype]}`

/**
 * Downloads the model file into the library's cache, under the same key the
 * library uses, so the library finds it there and never downloads it itself.
 * Safari still gathers the whole file in memory while saving it (briefly about
 * two copies), so this runs in its own worker that is closed before the model
 * loads: the download's memory is freed instead of adding to the load's.
 */
async function ensureModelCached(dtype: KokoroDtype): Promise<boolean> {
  let cache: Cache
  try {
    cache = await caches.open(MODEL_CACHE)
  } catch {
    return false // No Cache API: the library will download it itself.
  }
  const key = modelUrl(dtype)
  if (await cache.match(key)) return true
  const res = await fetch(key)
  if (!res.ok || !res.body) throw new Error(`Failed to load the voice model (HTTP ${res.status}).`)
  const total = Number(res.headers.get('Content-Length') ?? 0)
  let loaded = 0
  let lastPost = 0
  const counted = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, ctl) {
        loaded += chunk.byteLength
        const now = performance.now()
        if (now - lastPost > 250) {
          lastPost = now
          post({ type: 'downloading', loaded, total })
        }
        ctl.enqueue(chunk)
      },
      // Everything has arrived; Safari now writes the file to storage.
      flush() {
        post({ type: 'saving' })
      },
    }),
  )
  try {
    await cache.put(key, new Response(counted, { headers: res.headers }))
  } catch (e) {
    const why = (e as Error)?.message ?? String(e)
    if (/fetch|network|load failed/i.test(why)) throw e
    throw new Error(`Not enough storage to save the voice (${why}).`)
  }
  return false
}

// ---------------- Voice ----------------

// Each voice file is 510 style vectors of 256 floats.
const VOICE_BYTES = 510 * 256 * 4
const VOICE_CACHE = 'kokoro-voices'
const voiceUrl = (v: string) => `https://huggingface.co/${KOKORO_MODEL_ID}/resolve/main/voices/${v}.bin`

/**
 * kokoro-js reads voices from a cache keyed by their Hugging Face URL and
 * would otherwise download them (caching even an error page). Fill that cache
 * from this app's own copy so the voice works offline and can't get stuck.
 */
const voicesReady = new Set<string>()

async function ensureVoiceCached(voice: string): Promise<void> {
  if (voicesReady.has(voice)) return
  let cache: Cache
  try {
    cache = await caches.open(VOICE_CACHE)
  } catch {
    return // No Cache API: kokoro-js will download it.
  }
  const key = voiceUrl(voice)
  const hit = await cache.match(key)
  if (hit && (await hit.clone().arrayBuffer()).byteLength === VOICE_BYTES) {
    voicesReady.add(voice)
    return
  }
  if (hit) await cache.delete(key)
  try {
    const res = await fetch(new URL(`voices/${voice}.bin`, BASE_URL))
    if (!res.ok) return
    const buf = await res.arrayBuffer()
    if (buf.byteLength !== VOICE_BYTES) return
    await cache.put(key, new Response(buf, { headers: { 'Content-Type': 'application/octet-stream' } }))
    voicesReady.add(voice)
  } catch {
    // Offline and not cached: kokoro-js will report the download error.
  }
}

// ---------------- Speech ----------------

let tts: KokoroTTS | null = null

/** Splits text into the sentences the model reads one at a time (about 500 sounds each at most). */
function splitSentences(text: string): string[] {
  const splitter = new TextSplitterStream()
  splitter.push(text)
  return [...splitter]
}

function hasNaN(a: Float32Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== a[i]) return true
  return false
}

/** Longest stretch of near-silence in a sentence, in seconds (100 ms steps). */
function longestSilence(a: Float32Array, rate: number): number {
  const win = Math.round(rate / 10)
  let run = 0
  let best = 0
  for (let s = 0; s + win <= a.length; s += win) {
    let e = 0
    for (let i = s; i < s + win; i++) e += a[i] * a[i]
    if (Math.sqrt(e / win) < 0.005) best = Math.max(best, ++run)
    else run = 0
  }
  return (best * win) / rate
}

// Natural pauses in a sentence stay well under a second; a longer silence
// means the voice cut out (the half-size model does this after ~3 seconds).
const CUT_OFF_SEC = 1.5

async function generateAll(text: string, voice: string, speed: number, onSentence?: (i: number, t: string) => void) {
  if (!tts) throw new Error('not loaded')
  const parts: Float32Array[] = []
  let rate = 24000
  let retried = 0
  let broken = 0
  let cutOff = 0
  let i = 0
  for (const sentence of splitSentences(text)) {
    const first = await tts.generate(sentence, { voice: voice as 'af_heart', speed })
    let audio = first.audio as Float32Array
    let silenced = false
    rate = first.sampling_rate
    // The half-size model sometimes returns a broken (NaN) sentence; a tiny
    // speed change usually avoids it. Anything still broken becomes silence.
    if (hasNaN(audio)) {
      retried++
      const again = await tts.generate(sentence, { voice: voice as 'af_heart', speed: speed * 0.99 })
      audio = again.audio as Float32Array
      if (hasNaN(audio)) {
        broken++
        silenced = true
        audio = new Float32Array(audio.length)
      }
    }
    if (!silenced && longestSilence(audio, rate) > CUT_OFF_SEC) cutOff++
    parts.push(audio)
    onSentence?.(++i, sentence)
  }
  const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let off = 0
  for (const p of parts) {
    samples.set(p, off)
    off += p.length
  }
  return { samples, rate, retried, broken, cutOff }
}

self.onmessage = async (e: MessageEvent<KokoroRequest>) => {
  const m = e.data
  try {
    if (m.type === 'download') {
      const fromCache = await ensureModelCached(m.dtype)
      post({ type: 'downloaded', fromCache })
      return
    }

    if (m.type === 'split') {
      post({ type: 'split', parts: splitSentences(m.text) })
      return
    }

    if (m.type === 'load') {
      if (m.device === 'webgpu' && !('gpu' in self.navigator)) {
        post({ type: 'error', code: 'NO_WEBGPU', message: 'The graphics-chip engine (WebGPU) is not available on this phone.' })
        return
      }
      const t0 = performance.now()
      await ensureVoiceCached(m.voice)
      tts = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, { dtype: m.dtype, device: m.device })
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
      const { samples, rate, retried, broken, cutOff } = await generateAll(m.text, m.voice, m.speed ?? 1, (index, text) =>
        post({ type: 'sentence', index, text }),
      )
      post({ type: 'generated', samples, sampleRate: rate, ms: performance.now() - t0, retried, broken, cutOff }, [samples.buffer])
    }
  } catch (err) {
    post({ type: 'error', message: (err as Error)?.message ?? String(err) })
  }
}
