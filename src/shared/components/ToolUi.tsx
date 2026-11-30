import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { AlertCircle, X } from 'lucide-react'

export function IconButton({
  icon: Icon,
  label,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return (
    <button
      {...props}
      type={props.type ?? 'button'}
      className={`icon-button ${props.className ?? ''}`}
      aria-label={label}
      title={label}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  )
}
export function ToolHeader({
  title,
  detail,
  children,
}: {
  title: string
  detail?: string
  children?: ReactNode
}) {
  return (
    <header className="tool-header">
      <div>
        <h3>{title}</h3>
        {detail && <p>{detail}</p>}
      </div>
      <div className="tool-actions">{children}</div>
    </header>
  )
}
export function AsyncCheckbox({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean
  label?: string
  disabled?: boolean
  onChange(checked: boolean): Promise<boolean>
}) {
  const [pending, setPending] = useState<boolean>()
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={pending ?? checked}
      disabled={disabled || pending !== undefined}
      onChange={(event) => {
        const next = event.target.checked
        setPending(next)
        void onChange(next).finally(() => setPending(undefined))
      }}
    />
  )
}
export function ErrorNotice({ message, onDismiss }: { message?: string; onDismiss?: () => void }) {
  if (!message) return null
  return (
    <div className="error-notice" role="alert">
      <AlertCircle size={18} />
      <span>{message}</span>
      {onDismiss && <IconButton icon={X} label="Dismiss error" onClick={onDismiss} />}
    </div>
  )
}
export function ConfirmDialog({
  title,
  children,
  onConfirm,
  onCancel,
  busy = false,
  confirmLabel = 'Delete',
  busyLabel = 'Deleting...',
  destructive = true,
}: {
  title: string
  children: ReactNode
  onConfirm(): void
  onCancel(): void
  busy?: boolean
  confirmLabel?: string
  busyLabel?: string
  destructive?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      className="confirm-dialog"
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onCancel()
      }}
    >
      <h3 id={titleId}>{title}</h3>
      <p>{children}</p>
      <div className="tool-actions">
        <button className="utility-button" onClick={onCancel} disabled={busy} autoFocus>
          Cancel
        </button>
        <button className={`utility-button ${destructive ? 'danger' : 'primary'}`} onClick={onConfirm} disabled={busy}>
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
