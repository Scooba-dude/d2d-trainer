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
 * e.g. '18.4' from the user agent, or null if not iOS. Approximate: iOS 26 and
 * later still report 18.6 here, so ask the user when the exact version matters.
 */
export function iosVersion(): string | null {
  const m = /OS (\d+)_(\d+)(?:_(\d+))? like Mac OS X/.exec(navigator.userAgent)
  if (m) return `${m[1]}.${m[2]}${m[3] ? '.' + m[3] : ''}`
  if (isIOS()) {
    const v = /Version\/(\d+(?:\.\d+)*)/.exec(navigator.userAgent)
    return v ? v[1] : 'unknown'
  }
  return null
}

export async function hasWebGPU(): Promise<boolean> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
    if (!gpu) return false
    return (await gpu.requestAdapter()) != null
  } catch {
    return false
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
