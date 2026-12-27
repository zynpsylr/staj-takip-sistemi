import { useEffect, useRef, useState } from 'react'
import { download, idQuery } from '../api'
import type { Draft } from '../mailDraft'
import './MailCompose.css'

const isEmail = (value: string) => {
  const input = document.createElement('input')
  input.type = 'email'
  input.required = true
  input.value = value
  return input.validity.valid
}

/** Sağ alt köşede açılan e-posta penceresi. Gönder'e basılmadan hiçbir şey gitmez. */
export function MailCompose({ draft, ready, focusOnOpen, sending, error, onChange, onSend, onClose }: {
  draft: Draft
  /** E-posta son seçime göre yenilendi mi; yenilenene kadar gönderilemez. */
  ready: boolean
  focusOnOpen: boolean
  sending: boolean
  error: string
  onChange: (draft: Draft) => void
  onSend: () => void
  onClose: () => void
}) {
  const message = useRef<HTMLTextAreaElement>(null)
  const [excelError, setExcelError] = useState('')
  const recipientOk = isEmail(draft.recipient)

  useEffect(() => {
    if (!focusOnOpen) return
    message.current?.focus()
    message.current?.setSelectionRange(0, 0)
  }, [focusOnOpen])

  async function openExcel() {
    setExcelError('')
    try {
      await download(`/api/review/dispatch/preview/excel?${idQuery(draft.ids)}`, 'EK-3.xlsx')
    } catch {
      setExcelError('Excel indirilemedi. Tekrar deneyebilirsin.')
    }
  }

  return (
    <div className="mail-compose" role="dialog" aria-label="Büroya e-posta"
      onKeyDown={(e) => { if (e.key === 'Escape' && !sending) onClose() }}>
      <div className="mail-compose-head">
        <strong>Büroya e-posta</strong>
        <button type="button" aria-label="Kapat" disabled={sending} onClick={onClose}>×</button>
      </div>
      <div className="mail-compose-fields">
        <label className="mail-compose-line"><span>Alıcı</span>
          <input type="email" required value={draft.recipient} maxLength={255} disabled={sending}
            onChange={(e) => onChange({ ...draft, recipient: e.target.value })} />
        </label>
        {recipientOk && draft.recipient.trim() !== draft.defaultRecipient
          && <p className="mail-compose-hint muted small">Sonraki gönderimlerde de bu adres kullanılacak.</p>}
        <label className="mail-compose-line"><span>Konu</span>
          <input value={draft.subject} maxLength={255} disabled={sending}
            onChange={(e) => onChange({ ...draft, subject: e.target.value })} />
        </label>
        <textarea ref={message} aria-label="Mesaj" value={draft.body} maxLength={20000} disabled={sending}
          onChange={(e) => onChange({ ...draft, body: e.target.value, listStale: false })} />
        {draft.listStale && <p className="mail-compose-hint warn small" role="status">Mesajdaki öğrenci listesi yenilenmedi, kontrol et.</p>}
      </div>
      <div className="mail-compose-foot">
        <button type="button" className="link" onClick={openExcel}>Ek: EK-3 Excel ({draft.ids.length} öğrenci)</button>
        {(error || excelError) && <p className="error small" role="alert">{error || excelError}</p>}
        <div className="row-between">
          <span className="muted small">{draft.mode === 'outbox' && 'Test modu: gerçek e-posta gitmez.'}</span>
          <button type="button" disabled={sending || !ready || !recipientOk || !draft.subject.trim() || !draft.body.trim()} onClick={onSend}>
            {sending ? 'Gönderiliyor…' : 'Gönder'}
          </button>
        </div>
      </div>
    </div>
  )
}
