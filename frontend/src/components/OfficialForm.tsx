import { useEffect, useState } from 'react'
import { api, download, getToken, ApiError } from '../api'

/** Yetki başlığıyla PDF'i alıp sayfa içinde gösterir. `version` değişince yeniden yükler. */
export function PdfFrame({ src, version = 0, title }: { src: string; version?: number; title: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    let obj = ''
    setErr('')
    fetch(src, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => {
        obj = URL.createObjectURL(b)
        setUrl(obj)
      })
      .catch(() => setErr('Form yüklenemedi'))
    return () => {
      if (obj) URL.revokeObjectURL(obj)
    }
  }, [src, version])

  if (err) return <p className="error">{err}</p>
  if (!url) return <p className="muted">Form hazırlanıyor…</p>
  return <iframe className="pdf-frame" src={`${url}#view=FitH`} title={title} />
}

interface Props {
  appId: number | null
  form: 'ek1' | 'ek2'
  blank: 'ek1' | 'ek1a' | 'ek2'
  title: string
  version: number
  defaultEmail: string
}

/**
 * Resmi formun önizlemesi ve işlemleri: doldurulmuş PDF'i indir, yazdır,
 * staj yerine e-postayla gönder; isteyen boş resmi formu indirip kendisi doldurur.
 */
export function OfficialFormPanel({ appId, form, blank, title, version, defaultEmail }: Props) {
  const [to, setTo] = useState(defaultEmail)
  const [note, setNote] = useState('')
  const [showSend, setShowSend] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => setTo(defaultEmail), [defaultEmail])

  const filled = appId ? `/api/applications/${appId}/forms/${form}` : null
  const blankUrl = `/api/forms/blank/${blank}`

  async function openPrint() {
    if (!filled) return
    const res = await fetch(filled, { headers: { Authorization: `Bearer ${getToken()}` } })
    if (!res.ok) return setMsg('Form açılamadı')
    window.open(URL.createObjectURL(await res.blob()), '_blank')
  }

  async function send() {
    if (!appId) return
    setBusy(true)
    setMsg('')
    try {
      await api(`/api/applications/${appId}/forms/${form}/send`, { method: 'POST', body: JSON.stringify({ to, note: note || null }) })
      setMsg(`Form ${to} adresine gönderildi.`)
      setShowSend(false)
    } catch (e) {
      setMsg((e as ApiError).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="official">
      <div className="official-head">
        <strong>{title}</strong>
        <span className="small muted">{filled ? 'Bilgilerinle doldurulmuş resmi form' : 'Resmi form (boş). Kaydedince bilgilerin üzerine yazılır.'}</span>
      </div>
      <PdfFrame src={filled ?? blankUrl} version={version} title={title} />
      <div className="row official-actions">
        {filled && (
          <>
            <button type="button" onClick={() => download(`${filled}?download=true`, `${title}.pdf`)}>PDF indir</button>
            <button type="button" className="secondary" onClick={openPrint}>Yazdır</button>
            <button type="button" className="secondary" onClick={() => setShowSend(!showSend)}>Staj yerine e-postayla gönder</button>
          </>
        )}
        <button type="button" className="link" onClick={() => download(blankUrl, `${title} (boş).pdf`)}>
          Boş resmi formu indir
        </button>
      </div>
      {showSend && (
        <div className="send-box">
          <label>
            Alıcı e-posta (işyeri yetkilisi)
            <input type="email" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label>
            Not (isteğe bağlı)
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="İmzalayıp kaşeledikten sonra bana geri gönderebilir misiniz?" />
          </label>
          <button type="button" disabled={busy || !to} onClick={send}>Gönder</button>
        </div>
      )}
      {msg && <p className="small">{msg}</p>}
    </div>
  )
}
