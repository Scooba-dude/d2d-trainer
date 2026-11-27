// Saving files out of the app. On iPhone the share sheet ("Save to Files") is the
// most reliable way; elsewhere a normal download link is used.

export type SaveResult = 'shared' | 'downloaded' | 'cancelled' | 'needs-tap'

export async function saveFile(blob: Blob, filename: string): Promise<SaveResult> {
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: filename })
      return 'shared'
    } catch (err) {
      const name = (err as DOMException)?.name
      // AbortError: closed the share sheet. InvalidStateError: a share sheet is already opening.
      if (name === 'AbortError' || name === 'InvalidStateError') return 'cancelled'
      // NotAllowedError: the phone wants a fresh tap before it opens the share sheet.
      if (name === 'NotAllowedError') return 'needs-tap'
      // Anything else: fall through to a plain download.
    }
  }
  downloadWithLink(blob, filename)
  return 'downloaded'
}

export function downloadWithLink(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text()
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsText(file)
  })
}
