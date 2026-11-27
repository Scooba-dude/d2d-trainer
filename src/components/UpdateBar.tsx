// Shows "New version ready" when an update has downloaded. The app never
// reloads by itself, so an update can't interrupt a session or audio.
import { useRegisterSW } from 'virtual:pwa-register/react'

const CHECK_EVERY_MS = 30 * 60 * 1000

async function applyUpdate(updateServiceWorker: (reload?: boolean) => Promise<void>) {
  const reg = await navigator.serviceWorker?.getRegistration()
  if (reg?.waiting) {
    // Normal case: tell the waiting version to take over, then reload into it.
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
    void updateServiceWorker(true)
    // Safety net in case the takeover event never arrives.
    setTimeout(() => location.reload(), 4000)
  } else {
    // The new version is already active (e.g. the first launch after install):
    // a reload is all it takes.
    location.reload()
  }
}

export function UpdateBar() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return
      // Check for a new version when the app comes back to the foreground, and every 30 minutes.
      const check = () => {
        if (document.visibilityState === 'visible' && navigator.onLine) void registration.update().catch(() => {})
      }
      document.addEventListener('visibilitychange', check)
      setInterval(check, CHECK_EVERY_MS)
    },
  })

  if (!needRefresh) return null
  return (
    <div className="update-bar" role="status">
      <span>A new version is ready.</span>
      <button type="button" className="btn primary" onClick={() => void applyUpdate(updateServiceWorker)}>
        Update
      </button>
    </div>
  )
}
