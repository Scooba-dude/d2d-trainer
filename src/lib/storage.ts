// Asks the phone to keep this app's data permanently (not clear it when space runs low).

export interface StorageStatus {
  supported: boolean
  persisted: boolean
  usageBytes: number | null
  quotaBytes: number | null
}

export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return null
  }
}

export async function getStorageStatus(): Promise<StorageStatus> {
  const supported = !!navigator.storage?.persisted
  let persisted = false
  let usageBytes: number | null = null
  let quotaBytes: number | null = null
  try {
    if (supported) persisted = await navigator.storage.persisted()
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate()
      usageBytes = est.usage ?? null
      quotaBytes = est.quota ?? null
    }
  } catch {
    // Some browsers throw in private mode; report what we have.
  }
  return { supported, persisted, usageBytes, quotaBytes }
}

export function formatBytes(n: number | null): string {
  if (n == null) return 'unknown'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}
