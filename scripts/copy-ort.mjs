// Copies the files the Kokoro voice needs into public/ so the app serves them
// itself (no CDN), which keeps the voice working offline:
//   public/ort/<transformers version>/  the ONNX runtime engine (.mjs + .wasm)
//   public/voices/<voice>.bin           the voice style files
// The version folder means a library upgrade gets fresh files on the phone
// instead of reusing old cached ones. Runs automatically before dev and build.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const tfDir = join(root, 'node_modules', '@huggingface', 'transformers')
const version = JSON.parse(readFileSync(join(tfDir, 'package.json'), 'utf8')).version

// --- ONNX runtime ---
const ortRoot = join(root, 'public', 'ort')
rmSync(ortRoot, { recursive: true, force: true })
const ortDest = join(ortRoot, version)
mkdirSync(ortDest, { recursive: true })
const src = join(tfDir, 'dist')
const files = readdirSync(src).filter((f) => /^ort-wasm.*\.(wasm|mjs)$/.test(f))
if (files.length === 0) {
  console.error('copy-ort: no ort-wasm files found in', src)
  process.exit(1)
}
for (const f of files) copyFileSync(join(src, f), join(ortDest, f))
console.log(`copy-ort: copied ${files.join(', ')} to public/ort/${version}/`)

// --- Voices (only the ones the app offers) ---
const VOICES = ['af_heart']
const voiceSrc = join(root, 'node_modules', 'kokoro-js', 'voices')
const voiceDest = join(root, 'public', 'voices')
rmSync(voiceDest, { recursive: true, force: true })
mkdirSync(voiceDest, { recursive: true })
for (const v of VOICES) copyFileSync(join(voiceSrc, `${v}.bin`), join(voiceDest, `${v}.bin`))
console.log(`copy-ort: copied voices ${VOICES.join(', ')} to public/voices/`)
