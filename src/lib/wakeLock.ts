// Keeps the screen on (Screen Wake Lock API) until the returned function is
// called. iOS drops the lock whenever the app is hidden, so it's requested
// again each time the app comes back. Works in iPhone home-screen apps on
// iOS 18.4 and later; does nothing where unsupported.
export function keepScreenOn(): () => void {
  let sentinel: WakeLockSentinel | null = null
  let released = false

  const request = async () => {
    if (released || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return
    try {
      const s = await navigator.wakeLock.request('screen')
      if (released) void s.release().catch(() => {})
      else sentinel = s
    } catch {
      // Denied (e.g. Low Power Mode): carry on without it.
    }
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') void request()
  }

  void request()
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    released = true
    document.removeEventListener('visibilitychange', onVisible)
    void sentinel?.release().catch(() => {})
    sentinel = null
  }
}
