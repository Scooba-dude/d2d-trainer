import { useEffect, useRef, useState } from 'react'
import { useConfirm } from '../components/ConfirmDialog'
import { BackIcon } from '../components/Icons'
import { db } from '../db/db'
import {
  backupCounts,
  backupFilename,
  backupToBlob,
  currentCounts,
  describeCounts,
  exportBackup,
  importBackup,
  importLosesData,
  parseBackup,
  summarizeBackup,
} from '../db/backup'
import { toDateKey } from '../lib/dates'
import { isStandalone } from '../lib/device'
import { readFileAsText, saveFile } from '../lib/files'
import { navigate } from '../lib/route'
import { formatBytes, getStorageStatus, requestPersistentStorage, type StorageStatus } from '../lib/storage'

type Msg = { kind: 'ok' | 'error'; text: string } | null

export function Settings() {
  const confirm = useConfirm()
  const fileInput = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<Msg>(null)
  const [busy, setBusy] = useState(false)
  const [pendingSave, setPendingSave] = useState<{ blob: Blob; name: string } | null>(null)
  const [storage, setStorage] = useState<StorageStatus | null>(null)

  const refreshStorage = () => void getStorageStatus().then(setStorage)
  useEffect(refreshStorage, [])

  async function onExport() {
    setMsg(null)
    setBusy(true)
    try {
      const backup = await exportBackup(db)
      const blob = backupToBlob(backup)
      const name = backupFilename(toDateKey())
      const r = await saveFile(blob, name)
      if (r === 'needs-tap') setPendingSave({ blob, name })
      else if (r === 'shared' || r === 'downloaded')
        setMsg({ kind: 'ok', text: `Backup ready: ${summarizeBackup(backup)}. Keep the file somewhere safe, like iCloud Drive.` })
    } catch (e) {
      setMsg({ kind: 'error', text: `The backup couldn't be made. ${(e as Error).message}` })
    } finally {
      setBusy(false)
    }
  }

  async function onPendingSave() {
    if (!pendingSave) return
    const r = await saveFile(pendingSave.blob, pendingSave.name)
    if (r !== 'needs-tap') setPendingSave(null)
    if (r === 'shared' || r === 'downloaded') setMsg({ kind: 'ok', text: 'Backup file saved.' })
  }

  async function onImportFile(file: File | undefined) {
    if (fileInput.current) fileInput.current.value = ''
    if (!file) return
    setMsg(null)
    const parsed = parseBackup(await readFileAsText(file))
    if (!parsed.ok) {
      setMsg({ kind: 'error', text: parsed.error })
      return
    }
    const when = parsed.backup.exportedAt ? new Date(parsed.backup.exportedAt).toLocaleString() : 'an unknown date'
    const now = await currentCounts(db)
    const incoming = backupCounts(parsed.backup)
    const loses = importLosesData(now, incoming)
    const yes = await confirm({
      title: 'Replace all data?',
      body: (
        <>
          <p>
            <strong>Backup from {when}:</strong> {describeCounts(incoming)}.
          </p>
          <p>
            <strong>On this phone now:</strong> {describeCounts(now)}.
          </p>
          {loses && (
            <p className="bad" style={{ fontWeight: 700 }}>
              The backup has less than this phone in some areas. Anything newer on the phone will be lost. Export a backup
              first if you're not sure.
            </p>
          )}
          <p className="muted" style={{ marginBottom: 0 }}>
            Everything currently in the app will be replaced. This can't be undone. Generated audio isn't in backups and is
            remade when you need it.
          </p>
        </>
      ),
      confirmLabel: 'Replace my data',
      danger: true,
    })
    if (!yes) return
    setBusy(true)
    try {
      await importBackup(db, parsed.backup)
      setMsg({ kind: 'ok', text: `Backup restored: ${summarizeBackup(parsed.backup)}.` })
      refreshStorage()
    } catch (e) {
      setMsg({ kind: 'error', text: `Nothing was changed: the import failed. ${(e as Error).message}` })
    } finally {
      setBusy(false)
    }
  }

  async function onProtect() {
    const r = await requestPersistentStorage()
    refreshStorage()
    if (r === false)
      setMsg({
        kind: 'error',
        text: isStandalone()
          ? "The phone didn't grant protected storage. Data saved in the home-screen app is still kept; export backups regularly."
          : 'Open the app from its home-screen icon first. The phone only protects data for installed apps.',
      })
  }

  return (
    <div className="screen-inner">
      <div className="header-row">
        <button type="button" className="icon-btn" aria-label="Back to Home" onClick={() => navigate('home')}>
          <BackIcon />
        </button>
        <h1 style={{ flex: 1, margin: 0 }}>Settings</h1>
      </div>

      {msg && (
        <div className={msg.kind === 'error' ? 'error-box' : 'notice'} role="status">
          {msg.kind === 'error' ? <strong>Problem: </strong> : null}
          {msg.text}
        </div>
      )}

      <h2>Backup</h2>
      <p className="muted">
        Your data lives only on this phone. Export a backup now and then, and save it to iCloud Drive or Files.
      </p>
      <div className="btn-stack">
        <button type="button" className="btn primary" disabled={busy} onClick={() => void onExport()}>
          Export backup
        </button>
        {pendingSave && (
          <button type="button" className="btn" onClick={() => void onPendingSave()}>
            Tap to save the backup file
          </button>
        )}
        <button type="button" className="btn" disabled={busy} onClick={() => fileInput.current?.click()}>
          Import backup
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={(e) => void onImportFile(e.target.files?.[0])}
      />

      <h2>Storage</h2>
      <div className="card">
        <div className="status">
          <span>Protected from clearing</span>
          <strong className={storage?.persisted ? 'ok' : 'bad'}>
            {storage == null ? '…' : !storage.supported ? 'Not supported' : storage.persisted ? 'Yes' : 'No'}
          </strong>
        </div>
        <div className="status">
          <span>Space used</span>
          <strong>{formatBytes(storage?.usageBytes ?? null)}</strong>
        </div>
        <div className="status">
          <span>Opened as installed app</span>
          <strong className={isStandalone() ? 'ok' : 'bad'}>{isStandalone() ? 'Yes' : 'No'}</strong>
        </div>
      </div>
      {storage && storage.supported && !storage.persisted && (
        <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => void onProtect()}>
          Ask the phone to protect my data
        </button>
      )}

      <h2>Phase 1 tests</h2>
      <button type="button" className="btn" onClick={() => navigate('lab')}>
        Open the phone tests
      </button>

      <p className="muted small" style={{ marginTop: 28 }}>
        Version {__BUILD_ID__}
      </p>
    </div>
  )
}
