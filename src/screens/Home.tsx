import { GearIcon } from '../components/Icons'
import { formatDateKey } from '../lib/dates'
import { navigate } from '../lib/route'
import { useToday } from '../lib/useToday'

interface StreakView {
  label: string
  current: number | null
  best: number | null
  comingIn: string
}

// Streaks are calculated from saved history; each one switches on in its phase.
const STREAKS: StreakView[] = [
  { label: 'Check-in', current: null, best: null, comingIn: 'Phase 2' },
  { label: 'Routine', current: null, best: null, comingIn: 'Phase 4' },
  { label: 'Learn', current: null, best: null, comingIn: 'Phase 5' },
]

export function Home() {
  const today = useToday()
  return (
    <div className="screen-inner">
      <div className="header-row">
        <div>
          <h1>Home</h1>
          <div className="muted">{formatDateKey(today, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        </div>
        <button type="button" className="icon-btn" aria-label="Settings" onClick={() => navigate('settings')}>
          <GearIcon />
        </button>
      </div>

      <h2>Streaks</h2>
      {STREAKS.map((s) => (
        <div className="card streak-card" key={s.label}>
          <div>
            <div className="label">{s.label}</div>
            <div className="muted small">{s.current == null ? `Starts counting in ${s.comingIn}` : 'days in a row'}</div>
          </div>
          <div>
            <div className="streak-num">{s.current ?? '–'}</div>
            <div className="streak-best">Best {s.best ?? '–'}</div>
          </div>
        </div>
      ))}
    </div>
  )
}
