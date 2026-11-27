// Tiny hash-based navigation (#/checkin, #/settings ...). Hash links work on
// GitHub Pages without any server setup and survive the app being reopened.
import { useEffect, useState } from 'react'

export type Route = 'home' | 'checkin' | 'routine' | 'learn' | 'settings' | 'lab'

const ROUTES: readonly Route[] = ['home', 'checkin', 'routine', 'learn', 'settings', 'lab']

export function parseRoute(hash: string): Route {
  const name = hash.replace(/^#\/?/, '').split(/[/?]/)[0]
  return (ROUTES as readonly string[]).includes(name) ? (name as Route) : 'home'
}

export function navigate(route: Route): void {
  const target = route === 'home' ? '#/' : `#/${route}`
  if (location.hash !== target) location.hash = target
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}
