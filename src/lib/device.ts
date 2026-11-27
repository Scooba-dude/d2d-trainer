// Small facts about the phone the app is running on.

/** True when opened from the home-screen icon (full-screen app), not a Safari tab. */
export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true
}

export function isIOS(): boolean {
  const ua = navigator.userAgent
  // iPadOS reports itself as a Mac; touch points give it away.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

/**
 * e.g. '18.4' or '27.2', or null if not iOS. From iOS 26 on, Safari freezes the
 * "iPhone OS 18_x" part of the user agent, but its "Version/27.2" part is real.
 */
export function iosVersion(ua: string = navigator.userAgent): string | null {
  const os = /OS (\d+)_(\d+)(?:_(\d+))? like Mac OS X/.exec(ua)
  const safari = /Version\/(\d+(?:\.\d+)*)/.exec(ua)
  if (os) {
    if (safari && Number(safari[1].split('.')[0]) >= 26) return safari[1]
    return `${os[1]}.${os[2]}${os[3] ? '.' + os[3] : ''}`
  }
  if (isIOS()) return safari ? safari[1] : 'unknown'
  return null
}

export interface WebGPUInfo {
  available: boolean
  /** Half-precision maths on the graphics chip ("shader-f16"), needed by the half-size voice. */
  f16: boolean
}

export async function webgpuInfo(): Promise<WebGPUInfo> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: ReadonlySet<string> } | null> } }).gpu
    if (!gpu) return { available: false, f16: false }
    const adapter = await gpu.requestAdapter()
    if (!adapter) return { available: false, f16: false }
    return { available: true, f16: adapter.features.has('shader-f16') }
  } catch {
    return { available: false, f16: false }
  }
}

/**
 * Lets audio play with the iPhone's silent switch on and keeps it in the
 * "media playback" category (Safari 17+). Safe to call anywhere.
 */
export function setPlaybackAudioSession(): void {
  try {
    const nav = navigator as Navigator & { audioSession?: { type: string } }
    if (nav.audioSession && nav.audioSession.type !== 'playback') nav.audioSession.type = 'playback'
  } catch {
    // Not supported: nothing to do.
  }
}
