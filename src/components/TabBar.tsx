import type { ReactNode } from 'react'
import { navigate, type Route } from '../lib/route'
import { CheckInIcon, HomeIcon, LearnIcon, RoutineIcon } from './Icons'

const TABS: { route: Route; label: string; icon: ReactNode }[] = [
  { route: 'home', label: 'Home', icon: <HomeIcon /> },
  { route: 'checkin', label: 'Check-in', icon: <CheckInIcon /> },
  { route: 'routine', label: 'Routine', icon: <RoutineIcon /> },
  { route: 'learn', label: 'Learn', icon: <LearnIcon /> },
]

export function TabBar({ current }: { current: Route }) {
  // Settings and the test page live "under" Home, so Home stays highlighted there.
  const active: Route = current === 'settings' || current === 'lab' ? 'home' : current
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((t) => (
        <button
          key={t.route}
          type="button"
          className="tab"
          aria-current={active === t.route ? 'page' : undefined}
          onClick={() => navigate(t.route)}
        >
          {t.icon}
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  )
}
