// One shared audio player for the whole app, built on a real <audio> element
// (needed for playback with the screen locked) plus the Media Session API
// (lock-screen title and controls). Phase 5 adds the playlist on top of this.
import { useSyncExternalStore } from 'react'
import { setPlaybackAudioSession } from './device'

export interface PlayerTrack {
  id: string
  title: string
  blob: Blob
}

export interface PlayerState {
  trackId: string | null
  title: string
  playing: boolean
  currentTime: number
  duration: number
  error: string | null
}

const ARTWORK_BASE = import.meta.env.BASE_URL

class Player {
  private audio: HTMLAudioElement
  private url: string | null = null
  private listeners = new Set<() => void>()
  private state: PlayerState = { trackId: null, title: '', playing: false, currentTime: 0, duration: 0, error: null }

  constructor() {
    const a = document.createElement('audio')
    a.preload = 'auto'
    a.setAttribute('playsinline', '')
    a.style.display = 'none'
    document.body.appendChild(a)
    this.audio = a

    const sync = () => {
      this.set({
        playing: !a.paused && !a.ended,
        currentTime: a.currentTime || 0,
        duration: Number.isFinite(a.duration) ? a.duration : 0,
      })
      this.updatePositionState()
    }
    for (const ev of ['play', 'playing', 'pause', 'ended', 'timeupdate', 'loadedmetadata', 'durationchange', 'seeked']) {
      a.addEventListener(ev, sync)
    }
    a.addEventListener('play', () => this.setPlaybackState('playing'))
    a.addEventListener('pause', () => this.setPlaybackState('paused'))
    a.addEventListener('error', () => {
      this.set({ playing: false, error: 'The audio file could not be played.' })
    })
    this.installMediaSessionHandlers()
  }

  getState = (): PlayerState => this.state

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private set(patch: Partial<PlayerState>): void {
    this.state = { ...this.state, ...patch }
    for (const fn of this.listeners) fn()
  }

  load(track: PlayerTrack): void {
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = URL.createObjectURL(track.blob)
    this.audio.src = this.url
    this.audio.load()
    this.set({ trackId: track.id, title: track.title, currentTime: 0, duration: 0, playing: false, error: null })
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: 'D2D Trainer',
        artwork: [
          { src: `${ARTWORK_BASE}icon-192.png`, sizes: '192x192', type: 'image/png' },
          { src: `${ARTWORK_BASE}icon-512.png`, sizes: '512x512', type: 'image/png' },
        ],
      })
    }
  }

  async play(): Promise<void> {
    setPlaybackAudioSession()
    try {
      await this.audio.play()
      this.set({ error: null })
    } catch (err) {
      const name = (err as DOMException)?.name
      this.set({
        playing: false,
        error: name === 'NotAllowedError' ? 'Tap Play again to start the audio.' : 'The audio could not start.',
      })
    }
  }

  pause(): void {
    this.audio.pause()
  }

  toggle(): void {
    if (this.audio.paused) void this.play()
    else this.pause()
  }

  seek(seconds: number): void {
    const d = Number.isFinite(this.audio.duration) ? this.audio.duration : Infinity
    this.audio.currentTime = Math.max(0, Math.min(seconds, d))
  }

  skip(deltaSeconds: number): void {
    this.seek(this.audio.currentTime + deltaSeconds)
  }

  /** Remove the current track, e.g. when its audio file is deleted. */
  unload(trackId?: string): void {
    if (trackId && this.state.trackId !== trackId) return
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = null
    this.set({ trackId: null, title: '', playing: false, currentTime: 0, duration: 0, error: null })
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null
  }

  private setPlaybackState(s: MediaSessionPlaybackState): void {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = s
  }

  private updatePositionState(): void {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return
    const a = this.audio
    if (!Number.isFinite(a.duration) || a.duration <= 0) return
    try {
      navigator.mediaSession.setPositionState({
        duration: a.duration,
        playbackRate: a.playbackRate || 1,
        position: Math.min(a.currentTime, a.duration),
      })
    } catch {
      // Ignore: some versions reject position updates mid-seek.
    }
  }

  private installMediaSessionHandlers(): void {
    if (!('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => void this.play()],
      ['pause', () => this.pause()],
      ['seekbackward', (d) => this.skip(-(d.seekOffset ?? 15))],
      ['seekforward', (d) => this.skip(d.seekOffset ?? 15)],
      ['seekto', (d) => d.seekTime != null && this.seek(d.seekTime)],
    ]
    for (const [action, handler] of handlers) {
      try {
        ms.setActionHandler(action, handler)
      } catch {
        // Action not supported on this phone.
      }
    }
  }
}

let instance: Player | null = null

export function getPlayer(): Player {
  if (!instance) instance = new Player()
  return instance
}

export function usePlayer(): PlayerState {
  const p = getPlayer()
  return useSyncExternalStore(p.subscribe, p.getState)
}

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}
