// Phase 1 phone tests: (1) does audio keep playing with the screen locked,
// and (2) how fast can this phone make Kokoro speech?
import { useEffect, useRef, useState } from 'react'
import { BackIcon } from '../components/Icons'
import { PlayerControls } from '../components/PlayerControls'
import { db, getSetting, setSetting } from '../db/db'
import { iosVersion, isStandalone, webgpuInfo, type WebGPUInfo } from '../lib/device'
import { saveFile } from '../lib/files'
import { getPlayer, type PlayerTrack } from '../lib/player'
import { navigate } from '../lib/route'
import { getStorageStatus } from '../lib/storage'
import { keepScreenOn } from '../lib/wakeLock'
import {
  ENGINES,
  ENGINE_ORDER,
  LAB_BG_ID,
  LAB_BG_VERSION,
  LAB_KOKORO_ID,
  SAMPLE_VERSION,
  describeStage,
  friendlyKokoroError,
  mb,
  makeBackgroundTestAudio,
  runKokoroTest,
  type Engine,
  type EngineId,
  type KokoroResult,
  type KokoroStage,
} from './labTasks'

type YesNo = 'yes' | 'no' | 'skip'
// Results saved before the longer sample have no sentence counts.
type SavedKokoro = Omit<KokoroResult, 'blob' | 'sentences' | 'retried' | 'broken' | 'cutOff' | 'sample'> &
  Partial<Pick<KokoroResult, 'sentences' | 'retried' | 'broken' | 'cutOff' | 'sample'>> & { at: string }

/** What's saved while a voice test runs, so a crash can say where it stopped. */
interface RunningNote {
  engine: EngineId
  stage?: string
  hidden?: boolean
}

const sampleTrackId = (id: EngineId) => `${LAB_KOKORO_ID}:${id}`

interface LabResults {
  bgKeptPlaying?: YesNo
  bgLockControls?: YesNo
  bgOtherApp?: YesNo
  filesPlayback?: YesNo
  kokoro?: Partial<Record<EngineId, SavedKokoro>>
  kokoroErrors?: Partial<Record<EngineId, string>>
  crashes?: string[]
}

const RESULTS_KEY = 'lab:results'
const RUNNING_KEY = 'lab:kokoroRunning'
const LEFT_SCREEN = 'left-screen'
const HIDDEN_NOTE =
  "The screen locked or you switched apps during the test, so the timing isn't accurate. Run it again and keep this screen open until it finishes."

function fmtSec(ms: number): string {
  const s = ms / 1000
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
}

function fmtMinutes(sec: number): string {
  if (sec < 60) return `${Math.round(sec)} seconds`
  const m = Math.round(sec / 60)
  return `${m} minute${m === 1 ? '' : 's'}`
}

function verdict(speed: number, soundBroken = false): { text: string; cls: string } {
  if (soundBroken) return { text: 'Speed check only: the sound came out broken.', cls: 'pink' }
  if (speed >= 1.5) return { text: 'Good: fast enough for everyday use.', cls: 'ok' }
  if (speed >= 0.5) return { text: 'Workable: longer tracks will take a while to make.', cls: 'pink' }
  return { text: "Too slow for long tracks. I'll suggest an alternative.", cls: 'bad' }
}

export function LabScreen() {
  const [results, setResults] = useState<LabResults>({})
  const [bgTrack, setBgTrack] = useState<PlayerTrack | null>(null)
  const [bgProgress, setBgProgress] = useState<number | null>(null)
  const [bgError, setBgError] = useState<string | null>(null)
  const [webgpu, setWebgpu] = useState<WebGPUInfo | null>(null)
  const [running, setRunning] = useState<Engine | null>(null)
  const [stage, setStage] = useState<KokoroStage | null>(null)
  const [kError, setKError] = useState<{ text: string; detail: string } | null>(null)
  const [kTracks, setKTracks] = useState<Partial<Record<EngineId, PlayerTrack>>>({})
  const [crashNotice, setCrashNotice] = useState<string | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const [copyText, setCopyText] = useState('')
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  // Where the running test is, saved about once a second (see onStage).
  const runningRef = useRef<(RunningNote & { lastWrite: number; lastStage?: string }) | null>(null)
  // Latest results, so updates made after a long await never overwrite newer answers.
  const resultsRef = useRef<LabResults>({})

  useEffect(() => {
    void (async () => {
      const saved = await getSetting<LabResults>(RESULTS_KEY, {})
      // If a voice test was running when the app last closed, the phone probably stopped it.
      const wasRunning = await getSetting<RunningNote | null>(RUNNING_KEY, null)
      if (wasRunning) {
        const label = ENGINES[wasRunning.engine]?.label ?? 'Voice'
        const where = wasRunning.stage ? ` ${wasRunning.stage}` : ''
        const note = wasRunning.hidden
          ? `${label} test was stopped by the phone${where}, after the screen locked or the app went into the background.`
          : `${label} test stopped unexpectedly${where} (the phone may have run out of memory).`
        saved.crashes = [...(saved.crashes ?? []), note]
        await setSetting(RESULTS_KEY, saved)
        await db.settings.delete(RUNNING_KEY)
        setCrashNotice(note)
      }
      resultsRef.current = saved
      setResults(saved)
      const bg = await db.audio.get(LAB_BG_ID)
      if (bg && bg.textHash === LAB_BG_VERSION) setBgTrack({ id: LAB_BG_ID, title: 'Background test (10 min)', blob: bg.blob })
      // One voice sample per engine, to compare how they sound.
      await db.audio.delete(LAB_KOKORO_ID) // the single sample from the first round
      const tracks: Partial<Record<EngineId, PlayerTrack>> = {}
      for (const id of ENGINE_ORDER) {
        const k = await db.audio.get(sampleTrackId(id))
        if (k) tracks[id] = { id: sampleTrackId(id), title: `Voice sample: ${ENGINES[id].label}`, blob: k.blob }
      }
      setKTracks(tracks)
    })()
    void webgpuInfo().then(setWebgpu)
    void getStorageStatus().then((s) => setPersisted(s.supported ? s.persisted : null))
    // Leaving this screen stops a running voice test (noted in the results).
    return () => abortRef.current?.abort(LEFT_SCREEN)
  }, [])

  async function updateResults(patch: Partial<LabResults> | ((cur: LabResults) => Partial<LabResults>)) {
    const cur = resultsRef.current
    const next = { ...cur, ...(typeof patch === "function" ? patch(cur) : patch) }
    resultsRef.current = next
    setResults(next)
    await setSetting(RESULTS_KEY, next)
  }

  async function onMakeBg() {
    if (bgProgress != null) return
    setBgError(null)
    setBgProgress(0)
    const release = keepScreenOn()
    try {
      const { blob, durationSec } = await makeBackgroundTestAudio(setBgProgress)
      await db.audio.put({ trackId: LAB_BG_ID, textHash: LAB_BG_VERSION, voice: '', blob, durationSec, createdAt: Date.now() })
      setBgTrack({ id: LAB_BG_ID, title: 'Background test (10 min)', blob })
    } catch (e) {
      setBgError(`The test audio couldn't be made. ${(e as Error).message}`)
    } finally {
      release()
      setBgProgress(null)
    }
  }

  async function onSaveBg() {
    if (!bgTrack || saving) return
    setSaving(true)
    try {
      const r = await saveFile(bgTrack.blob, 'd2d-background-test.mp3')
      setBgError(r === 'needs-tap' ? 'The phone needs one more tap: tap "Save test MP3 to Files" again.' : null)
    } finally {
      setSaving(false)
    }
  }

  function saveRunning() {
    const r = runningRef.current
    if (!r) return
    r.lastWrite = performance.now()
    const note: RunningNote = { engine: r.engine, stage: r.stage, hidden: r.hidden }
    void setSetting(RUNNING_KEY, note)
  }

  // Shows the stage, and saves it (at most about once a second, and whenever
  // the stage changes) so that if the phone closes the app we know where.
  function onStage(s: KokoroStage) {
    setStage(s)
    const r = runningRef.current
    if (!r) return
    r.stage = describeStage(s)
    if (s.stage !== r.lastStage || performance.now() - r.lastWrite > 1000) {
      r.lastStage = s.stage
      saveRunning()
    }
  }

  async function onRunKokoro(engine: Engine) {
    if (running) return
    // Keep the screen on, requested straight from the tap. If the phone still
    // locks or the app is hidden, the timing would include the paused time.
    const release = keepScreenOn()
    let wentHidden = false
    // Remember whether the app is in the background right now, so a crash
    // note can say whether the phone closed it there or on screen.
    const onVisibility = () => {
      const hidden = document.visibilityState === 'hidden'
      if (hidden) wentHidden = true
      if (runningRef.current) runningRef.current.hidden = hidden
      saveRunning()
    }
    document.addEventListener('visibilitychange', onVisibility)
    setKError(null)
    setCrashNotice(null)
    setRunning(engine)
    setStage(null)
    const ac = new AbortController()
    abortRef.current = ac
    runningRef.current = { engine: engine.id, lastWrite: 0 }
    saveRunning()
    try {
      const r = await runKokoroTest(engine, onStage, ac.signal)
      if (wentHidden) {
        setKError({ text: HIDDEN_NOTE, detail: 'screen locked or app hidden during the test' })
        await updateResults((cur) => ({ kokoroErrors: { ...(cur.kokoroErrors ?? {}), [engine.id]: HIDDEN_NOTE } }))
        return
      }
      const { blob, ...rest } = r
      const trackId = sampleTrackId(engine.id)
      await db.audio.put({ trackId, textHash: engine.id, voice: 'af_heart', blob, durationSec: r.audioSec, createdAt: Date.now() })
      getPlayer().unload(trackId)
      setKTracks((cur) => ({ ...cur, [engine.id]: { id: trackId, title: `Voice sample: ${engine.label}`, blob } }))
      await updateResults((cur) => {
        const errs = { ...(cur.kokoroErrors ?? {}) }
        delete errs[engine.id]
        return { kokoro: { ...(cur.kokoro ?? {}), [engine.id]: { ...rest, at: new Date().toISOString() } }, kokoroErrors: errs }
      })
    } catch (e) {
      if ((e as { code?: string }).code === 'ABORTED') {
        if (ac.signal.reason === LEFT_SCREEN) {
          await updateResults((cur) => ({
            kokoroErrors: { ...(cur.kokoroErrors ?? {}), [engine.id]: 'Stopped because you left the Phone tests screen. Stay on this screen until it finishes.' },
          }))
        }
      } else {
        const text = friendlyKokoroError(e)
        const detail = String((e as Error)?.message ?? e)
        setKError({ text, detail })
        await updateResults((cur) => ({ kokoroErrors: { ...(cur.kokoroErrors ?? {}), [engine.id]: `${text} (${detail})` } }))
      }
    } finally {
      document.removeEventListener('visibilitychange', onVisibility)
      release()
      runningRef.current = null
      await db.settings.delete(RUNNING_KEY)
      setRunning(null)
      setStage(null)
    }
  }

  function onStop() {
    abortRef.current?.abort()
  }

  // Built without any waiting: iPhones only allow copying straight inside the tap.
  function buildResultsText(): string {
    const yn = (v?: YesNo) => (v === 'yes' ? 'yes' : v === 'no' ? 'NO' : v === 'skip' ? 'skipped' : 'not answered')
    const lines = [
      'D2D Trainer: Phase 1 test results',
      `App version: ${__BUILD_ID__}`,
      `iOS: ${iosVersion() ?? 'not iOS'} | opened as installed app: ${isStandalone() ? 'yes' : 'no'}`,
      `Graphics chip (WebGPU): ${webgpu?.available ? 'available' : 'not available'} | half precision (shader-f16): ${webgpu?.f16 ? 'yes' : 'no'} | storage protected: ${persisted == null ? 'unknown' : persisted ? 'yes' : 'no'}`,
      `Processor cores reported: ${navigator.hardwareConcurrency ?? 'unknown'} | cross-origin isolated: ${self.crossOriginIsolated ? 'yes' : 'no'}`,
      `Browser: ${navigator.userAgent}`,
      '',
      '(If the iOS version above looks wrong, please type yours from Settings > General > About.)',
      '',
      'Test 1: screen locked',
      `- Kept playing with the screen locked: ${yn(results.bgKeptPlaying)}`,
      `- Lock-screen controls worked: ${yn(results.bgLockControls)}`,
      `- Kept playing while in another app: ${yn(results.bgOtherApp)}`,
      `- Played from the Files app when locked: ${yn(results.filesPlayback)}`,
      '',
      'Test 2: voice speed',
    ]
    for (const id of ENGINE_ORDER) {
      const k = results.kokoro?.[id]
      const err = results.kokoroErrors?.[id]
      if (k)
        lines.push(
          `- ${ENGINES[id].label}: speed ${k.speed.toFixed(2)}x real time; load ${fmtSec(k.loadMs)}; warm-up ${fmtSec(k.warmupMs ?? 0)}; ` +
            `${k.audioSec.toFixed(1)} s of speech made in ${fmtSec(k.genMs)}; MP3 in ${fmtSec(k.mp3Ms)} (${Math.round(k.mp3Bytes / 1024)} KB)` +
            (k.sample === SAMPLE_VERSION
              ? `; ${k.sentences} sentences: ${k.retried ?? 0} remade, ${k.broken ?? 0} still broken, ${k.cutOff ?? 0} cut out partway`
              : ' (earlier, shorter sample)'),
        )
      if (err) lines.push(`- ${ENGINES[id].label} error: ${err}`)
      if (!k && !err) lines.push(`- ${ENGINES[id].label}: not run`)
    }
    for (const c of results.crashes ?? []) lines.push(`- ${c}`)
    return lines.join('\n')
  }

  function onCopy() {
    const text = buildResultsText()
    setCopyText(text)
    if (!navigator.clipboard?.writeText) {
      setCopyState('manual')
      return
    }
    navigator.clipboard.writeText(text).then(
      () => setCopyState('copied'),
      () => setCopyState('manual'),
    )
  }

  const stageText = (() => {
    if (!running) return ''
    if (!stage) return 'Starting…'
    const which = (n: number, of: number) => (of > 1 ? ` (engine ${n} of ${of})` : '')
    switch (stage.stage) {
      case 'downloading':
        return stage.loadedBytes > 0
          ? `Getting the voice (downloads the first time only): ${mb(stage.loadedBytes)} of ${mb(stage.totalBytes)} MB`
          : 'Getting the voice ready…'
      case 'saving':
        return 'Saving the voice to the phone…'
      case 'loading':
        return `Loading the voice into memory${which(stage.engineNo, stage.engines)}…`
      case 'warming':
        return `Warming up the voice${which(stage.engineNo, stage.engines)}…`
      case 'generating':
        return stage.sentence === 0 ? 'Making speech…' : `Making speech… (${stage.sentence} of ${stage.of} sentences done)`
      case 'encoding':
        return 'Saving as MP3…'
    }
  })()

  const stageFraction =
    stage?.stage === 'downloading' && stage.totalBytes > 0
      ? stage.loadedBytes / stage.totalBytes
      : stage?.stage === 'generating'
        ? stage.sentence / stage.of
        : stage?.stage === 'encoding'
          ? 1
          : null

  // Whether this phone can run an engine at all (null while still checking).
  const canRun = (e: Engine): boolean | null => {
    if (e.needs === 'nothing') return true
    if (webgpu == null) return null
    return e.needs === 'webgpu' ? webgpu.available : webgpu.available && webgpu.f16
  }

  const ENGINE_HINT: Record<EngineId, string> = {
    standard: 'The same test as last time, with a longer sample. Takes about 3 minutes.',
    standard2: 'Two copies of the voice share the work. No extra download.',
    fastHalf: 'A speed check of the graphics chip with a smaller voice. Its sound is known to cut out partway through sentences, so only the speed counts.',
    fast: 'Optional, and last: this one closed the app last time. If it does again, the app will now say where.',
  }

  const YesNoRow = ({ q, field, allowSkip }: { q: string; field: keyof LabResults; allowSkip?: boolean }) => (
    <div className="result-row">
      <div className="q">{q}</div>
      <div className="choice-row">
        {(['yes', 'no', ...(allowSkip ? ['skip'] : [])] as YesNo[]).map((v) => (
          <button
            key={v}
            type="button"
            className="btn quiet"
            aria-pressed={results[field] === v}
            onClick={() => void updateResults({ [field]: v })}
          >
            {v === 'yes' ? 'Yes' : v === 'no' ? 'No' : "Didn't try"}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <div className="screen-inner">
      <div className="header-row">
        <button type="button" className="icon-btn" aria-label="Back to Settings" onClick={() => navigate('settings')}>
          <BackIcon />
        </button>
        <h1 style={{ flex: 1, margin: 0 }}>Phone tests</h1>
      </div>

      {!isStandalone() && (
        <div className="notice">
          <strong className="pink">Open from the home screen.</strong> You're in a browser tab. For a real test, add the app to
          your Home Screen and open it from that icon.
        </div>
      )}

      {/* ---------------- Test 1 ---------------- */}
      <h2>Test 1: Audio with the screen locked</h2>
      <div className="card">
        {!bgTrack ? (
          <>
            <p>First, make a 10-minute test track. A voice says "Minute 1, still playing" every minute, with a soft chime every 15 seconds.</p>
            {bgProgress == null ? (
              <button type="button" className="btn primary" onClick={() => void onMakeBg()}>
                Make the test audio
              </button>
            ) : (
              <>
                <p style={{ fontWeight: 600, marginBottom: 0 }}>Making test audio… {Math.round(bgProgress * 100)}%</p>
                <div className="progress">
                  <div style={{ width: `${Math.round(bgProgress * 100)}%` }} />
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <ol className="steps">
              <li>Tap Play.</li>
              <li>Press the side button to lock the phone.</li>
              <li>Wait at least 2 minutes. You should hear "Minute 1" and "Minute 2".</li>
              <li>Wake the screen without unlocking: check the title "Background test" and try Pause and Play there.</li>
              <li>Unlock, switch to another app (like Messages) and listen for another minute.</li>
            </ol>
            <PlayerControls track={bgTrack} />
            <YesNoRow q="Did it keep playing with the screen locked?" field="bgKeptPlaying" />
            <YesNoRow q="Did Pause and Play on the lock screen work?" field="bgLockControls" />
            <YesNoRow q="Did it keep playing while you were in another app?" field="bgOtherApp" />

            <h2 style={{ marginTop: 24 }}>Backup option: the Files app</h2>
            <p className="muted">
              Save the test MP3 to the Files app, play it from there, and lock the screen. This checks the "Download MP3" fallback.
            </p>
            <button type="button" className="btn" disabled={saving} onClick={() => void onSaveBg()}>
              Save test MP3 to Files
            </button>
            <YesNoRow q="Did it keep playing from the Files app with the screen locked?" field="filesPlayback" allowSkip />
          </>
        )}
        {bgError && (
          <div className="error-box">
            <strong>Problem: </strong>
            {bgError}
          </div>
        )}
      </div>

      {/* ---------------- Test 2 ---------------- */}
      <h2>Test 2: How fast your phone makes speech</h2>
      <div className="card">
        <p>
          Each test makes about 80 seconds of speech with the Kokoro voice and times it. The first run of each downloads its
          voice once, so use Wi-Fi. <strong>Stay on this screen until it finishes</strong>: the screen stays on by itself, and
          locking the phone or switching apps spoils the timing.
        </p>
        <p className="muted">Run them in order, top to bottom.</p>
        <div className="status">
          <span>Graphics chip (WebGPU)</span>
          <strong className={webgpu?.available ? 'ok' : 'muted'}>
            {webgpu == null ? 'checking…' : !webgpu.available ? 'Not available' : webgpu.f16 ? 'Available' : 'Available (no half precision)'}
          </strong>
        </div>

        {crashNotice && (
          <div className="error-box">
            <strong>Last test stopped: </strong>
            {crashNotice}
          </div>
        )}

        {running ? (
          <>
            <p style={{ marginTop: 12, fontWeight: 600 }}>
              {running.label}: {stageText}
            </p>
            {stageFraction != null && (
              <div className="progress">
                <div style={{ width: `${Math.round(Math.min(1, stageFraction) * 100)}%` }} />
              </div>
            )}
            <button type="button" className="btn quiet" onClick={onStop}>
              Stop
            </button>
          </>
        ) : (
          <div className="btn-stack" style={{ marginTop: 12 }}>
            {ENGINE_ORDER.map((id, i) => {
              const e = ENGINES[id]
              const ok = canRun(e)
              const done = results.kokoro?.[id]?.sample === SAMPLE_VERSION
              return (
                <div key={id}>
                  <button
                    type="button"
                    className={`btn ${i === 0 && !done ? 'primary' : ''}`}
                    disabled={ok !== true}
                    onClick={() => void onRunKokoro(e)}
                  >
                    {i + 1}. {done ? 'Run again: ' : 'Run '}
                    {e.label}
                  </button>
                  <p className="muted small" style={{ margin: '6px 4px 4px' }}>
                    {ok === false
                      ? e.needs === 'webgpu-f16'
                        ? "This phone's graphics chip can't do half-precision maths, so this test can't run here."
                        : "This test needs the graphics chip, which isn't available here."
                      : `${ENGINE_HINT[id]}${id !== 'standard2' ? ` ${e.downloadMB} MB download the first time.` : ''}`}
                  </p>
                </div>
              )
            })}
          </div>
        )}

        {kError && (
          <div className="error-box">
            <strong>Problem: </strong>
            {kError.text}
            <div className="muted small" style={{ marginTop: 6 }}>
              Details: {kError.detail}
            </div>
          </div>
        )}

        {!running &&
          !kError &&
          ENGINE_ORDER.map((id) =>
            results.kokoroErrors?.[id] ? (
              <p key={id} className="muted small" style={{ marginTop: 12 }}>
                Last {ENGINES[id].label} try: {results.kokoroErrors[id]}
              </p>
            ) : null,
          )}

        {ENGINE_ORDER.map((id) => {
          const k = results.kokoro?.[id]
          if (!k) return null
          const v = verdict(k.speed, (k.cutOff ?? 0) > 0 || (k.broken ?? 0) > 0)
          const track = kTracks[id]
          return (
            <div key={id} style={{ marginTop: 20 }}>
              <strong>{ENGINES[id].label} result</strong>
              {k.sample !== SAMPLE_VERSION && <span className="muted small"> (earlier, shorter sample)</span>}
              <div className="stat-grid">
                <span>Speed</span>
                <span className={`v ${v.cls}`}>{k.speed.toFixed(2)}× real time</span>
                <span>Voice load time</span>
                <span className="v">{fmtSec(k.loadMs)}</span>
                <span>Speech made</span>
                <span className="v">{k.audioSec.toFixed(1)} s</span>
                <span>Time to make it</span>
                <span className="v">{fmtSec(k.genMs)}</span>
                <span>Saving as MP3</span>
                <span className="v">{fmtSec(k.mp3Ms)}</span>
              </div>
              <p className={v.cls} style={{ fontWeight: 600 }}>
                {v.text}
              </p>
              <p className="muted">A 10-minute track would take about {fmtMinutes(600 / k.speed)} to make.</p>
              {(k.broken ?? 0) > 0 && (
                <p className="bad">
                  {k.broken} of {k.sentences} sentences came out broken and are silent in the sample.
                </p>
              )}
              {(k.cutOff ?? 0) > 0 && (
                <p className="bad">
                  In {k.cutOff} of {k.sentences} sentences the voice cut out partway, so this voice isn't usable as it is.
                </p>
              )}
              {track && <PlayerControls track={track} />}
            </div>
          )
        })}
      </div>

      {/* ---------------- Report ---------------- */}
      <h2>Send me your results</h2>
      <p className="muted">When you've done the tests, copy the results and paste them into our chat.</p>
      <button type="button" className="btn primary" onClick={onCopy}>
        Copy results
      </button>
      {copyState === 'copied' && <p className="ok" style={{ marginTop: 10 }}>Copied. Paste it into the chat.</p>}
      {copyState === 'manual' && (
        <>
          <p className="muted" style={{ marginTop: 10 }}>
            Couldn't copy automatically. Press and hold the text below, tap Select All, then Copy.
          </p>
          <textarea readOnly value={copyText} rows={12} style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 10, fontSize: 14 }} />
        </>
      )}
    </div>
  )
}
