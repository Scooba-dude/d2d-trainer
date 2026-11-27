// A big-button confirmation sheet. Usage:
//   const confirm = useConfirm()
//   if (await confirm({ title: 'Delete?', body: '...', confirmLabel: 'Delete', danger: true })) ...
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

export interface ConfirmOptions {
  title: string
  body?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

type ConfirmFn = (o: ConfirmOptions) => Promise<boolean>

const Ctx = createContext<ConfirmFn | null>(null)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<((v: boolean) => void) | null>(null)
  const confirmBtn = useRef<HTMLButtonElement>(null)

  const confirm = useCallback<ConfirmFn>((o) => {
    resolver.current?.(false)
    setOpts(o)
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const close = (v: boolean) => {
    resolver.current?.(v)
    resolver.current = null
    setOpts(null)
  }

  useEffect(() => {
    if (opts) confirmBtn.current?.focus()
  }, [opts])

  return (
    <Ctx.Provider value={confirm}>
      {children}
      {opts && (
        <div className="dialog-backdrop" onClick={() => close(false)}>
          <div
            className="dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && close(false)}
          >
            <h2 id="confirm-title">{opts.title}</h2>
            {opts.body && <div style={{ marginBottom: 20 }}>{opts.body}</div>}
            <button ref={confirmBtn} type="button" className={`btn ${opts.danger ? 'danger' : 'primary'}`} onClick={() => close(true)}>
              {opts.confirmLabel ?? 'OK'}
            </button>
            <button type="button" className="btn quiet" onClick={() => close(false)}>
              {opts.cancelLabel ?? 'Cancel'}
            </button>
          </div>
        </div>
      )}
    </Ctx.Provider>
  )
}

export function useConfirm(): ConfirmFn {
  const fn = useContext(Ctx)
  if (!fn) throw new Error('useConfirm must be used inside <ConfirmProvider>')
  return fn
}
