// Draws the app icon (a pink door on black) and writes the PNG sizes the
// phone needs into public/. No image tools required: a tiny PNG encoder below.
// Run with: npm run icons
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const PINK = [0xff, 0x2d, 0x95]

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgb) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB
  const raw = Buffer.alloc(size * (size * 3 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0
    rgb.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// Shape test in unit coordinates (0..1). Returns 'pink', 'black' or null (background).
function shapeAt(x, y, scale) {
  // scale < 1 shrinks the drawing toward the centre (for the maskable safe zone).
  const u = (x - 0.5) / scale + 0.5
  const v = (y - 0.5) / scale + 0.5
  const w = 0.4 // door width
  const left = 0.5 - w / 2
  const right = 0.5 + w / 2
  const archCy = 0.18 + w / 2 // centre of the arched top
  const bottom = 0.84
  const inRect = u >= left && u <= right && v >= archCy && v <= bottom
  const inArch = (u - 0.5) ** 2 + (v - archCy) ** 2 <= (w / 2) ** 2 && v <= archCy
  if (!inRect && !inArch) return null
  // Door knob
  if ((u - (right - 0.075)) ** 2 + (v - 0.56) ** 2 <= 0.028 ** 2) return 'black'
  // Small window near the top
  if ((u - 0.5) ** 2 + (v - archCy) ** 2 <= 0.07 ** 2) return 'black'
  return 'pink'
}

function render(size, scale) {
  const rgb = Buffer.alloc(size * size * 3)
  const SS = 4 // 4x4 supersampling for smooth edges
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let pink = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const s = shapeAt((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, scale)
          if (s === 'pink') pink++
        }
      }
      const a = pink / (SS * SS)
      const i = (py * size + px) * 3
      rgb[i] = Math.round(PINK[0] * a)
      rgb[i + 1] = Math.round(PINK[1] * a)
      rgb[i + 2] = Math.round(PINK[2] * a)
    }
  }
  return png(size, rgb)
}

const outputs = [
  ['apple-touch-icon.png', 180, 1],
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.78],
]
for (const [name, size, scale] of outputs) {
  writeFileSync(join(pub, name), render(size, scale))
  console.log('wrote', name)
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" rx="18" fill="#000"/>
<path d="M30 38 A20 20 0 0 1 70 38 V84 H30 Z" fill="#FF2D95"/>
<circle cx="62.5" cy="56" r="2.8" fill="#000"/>
<circle cx="50" cy="38" r="7" fill="#000"/>
</svg>
`
writeFileSync(join(pub, 'favicon.svg'), svg)
console.log('wrote favicon.svg')
