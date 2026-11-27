// Today's date key that stays correct when the app is left open overnight:
// it updates at local midnight and whenever the app comes back to the screen.
import { useEffect, useState } from 'react'
import { toDateKey, type DateKey } from './dates'

export function useToday(): DateKey {
  const [today, setToday] = useState<DateKey>(() => toDateKey())

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => setToday(toDateKey())
    const scheduleMidnight = () => {
      const now = new Date()
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
      timer = setTimeout(() => {
        refresh()
        scheduleMidnight()
      }, next.getTime() - now.getTime())
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        refresh()
        clearTimeout(timer)
        scheduleMidnight()
      }
    }
    scheduleMidnight()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return today
}
