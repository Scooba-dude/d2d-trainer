// Records the short spoken markers used by the Phase 1 "screen locked" test,
// using the Mac's built-in `say` voice, and saves them as small MP3s in public/lab/.
// The results are committed, so this only needs to run on a Mac if the wording changes.
// Run with: npm run lab-audio
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Mp3Encoder } from '@breezystack/lamejs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'public', 'lab')
const tmp = join(root, 'scripts', '.lab-audio-tmp')
mkdirSync(outDir, { recursive: true })
mkdirSync(tmp, { recursive: true })

const RATE = 24000
const clips = [
  ['m00', 'Background test started. Lock your screen now. You will hear a check in every minute.'],
  ...Array.from({ length: 9 }, (_, i) => [`m0${i + 1}`, `Minute ${i + 1}. Still playing.`]),
  ['m10', 'Ten minutes. Test complete. The audio kept playing.'],
]

// Minimal WAV reader for the 16-bit mono files `say` writes.
function readWavPcm16(buf) {
  let off = 12
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4)
    const size = buf.readUInt32LE(off + 4)
    if (id === 'data') {
      return new Int16Array(buf.buffer.slice(buf.byteOffset + off + 8, buf.byteOffset + off + 8 + size))
    }
    off += 8 + size + (size % 2)
  }
  throw new Error('no data chunk')
}

for (const [name, text] of clips) {
  const wav = join(tmp, `${name}.wav`)
  execFileSync('/usr/bin/say', ['-o', wav, `--data-format=LEI16@${RATE}`, text])
  const pcm = readWavPcm16(readFileSync(wav))
  const enc = new Mp3Encoder(1, RATE, 48)
  const parts = []
  for (let i = 0; i < pcm.length; i += 1152) parts.push(enc.encodeBuffer(pcm.subarray(i, i + 1152)))
  parts.push(enc.flush())
  const mp3 = Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)))
  writeFileSync(join(outDir, `${name}.mp3`), mp3)
  console.log(`wrote lab/${name}.mp3 (${(pcm.length / RATE).toFixed(1)} s, ${mp3.length} bytes)`)
}
rmSync(tmp, { recursive: true, force: true })
