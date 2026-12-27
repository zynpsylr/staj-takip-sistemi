import { useEffect, useRef } from 'react'
import './ConfirmDialog.css'

/** Tarayıcının confirm() penceresi yerine sitenin görünümünde onay kutusu.
 * Odak "Vazgeç"te başlar; Esc ve kutunun dışına tıklamak vazgeçer. */
export function ConfirmDialog({ open, title, message, confirmLabel, onConfirm, onCancel }: {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) { d.showModal(); cancelRef.current?.focus() }
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className="confirm-dialog" aria-labelledby="confirm-title"
      onCancel={(e) => { e.preventDefault(); onCancel() }}
      onClick={(e) => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="confirm-box">
        <h2 id="confirm-title">{title}</h2>
        <p>{message}</p>
        <div className="confirm-actions">
          <button type="button" ref={cancelRef} className="secondary" onClick={onCancel}>Vazgeç</button>
          <button type="button" className="danger" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </dialog>
  )
}
