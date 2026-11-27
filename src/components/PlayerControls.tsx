import { formatTime, getPlayer, usePlayer, type PlayerTrack } from '../lib/player'
import { PauseIcon, PlayIcon } from './Icons'

/**
 * Play/pause and position for one track. The track's audio must already be
 * loaded from the database (passed in), because iPhones only allow audio to
 * start directly inside a tap, with no waiting in between.
 */
export function PlayerControls({ track }: { track: PlayerTrack | null }) {
  const s = usePlayer()
  const p = getPlayer()
  const mine = !!track && s.trackId === track.id

  const onPlayPause = () => {
    if (!track) return
    if (!mine) {
      p.load(track)
      void p.play()
    } else {
      p.toggle()
    }
  }

  return (
    <div className="player">
      <div className="btn-row">
        <button type="button" className="btn quiet" disabled={!mine} onClick={() => p.skip(-15)} aria-label="Back 15 seconds">
          −15s
        </button>
        <button type="button" className="btn primary" disabled={!track} onClick={onPlayPause} style={{ flex: 2 }}>
          {mine && s.playing ? <PauseIcon /> : <PlayIcon />}
          <span>{mine && s.playing ? 'Pause' : 'Play'}</span>
        </button>
        <button type="button" className="btn quiet" disabled={!mine} onClick={() => p.skip(15)} aria-label="Forward 15 seconds">
          +15s
        </button>
      </div>
      <input
        type="range"
        min={0}
        max={mine ? Math.max(1, Math.floor(s.duration)) : 1}
        step={1}
        value={mine ? Math.floor(s.currentTime) : 0}
        disabled={!mine}
        aria-label="Position"
        onChange={(e) => p.seek(Number(e.target.value))}
      />
      <div className="player-time">
        <span>{formatTime(mine ? s.currentTime : 0)}</span>
        <span>{formatTime(mine ? s.duration : 0)}</span>
      </div>
      {mine && s.error && (
        <div className="error-box">
          <strong>Problem: </strong>
          {s.error}
        </div>
      )}
    </div>
  )
}
