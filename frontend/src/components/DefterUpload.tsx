import { useState } from 'react'
import { api, download, getToken, type Application, type Doc, type Status } from '../api'

/** Öğrencinin defter yükleyebildiği aşamalar. */
export const DEFTER_OPEN: Status[] = ['buroya_gonderildi', 'imzali_belge_yuklendi', 'defter_bekleniyor', 'defter_duzeltme_istendi']

const SAMPLES = [
  ['Defter kapağı örneği', '/ornekler/staj-defteri-kapagi.docx'],
  ['Defter sayfası örneği', '/ornekler/staj-defteri-sayfasi.docx'],
]

export function DefterSamples() {
  return (
    <div className="row">
      {SAMPLES.map(([label, href]) => <a key={href} className="button secondary" href={href} download>{label}</a>)}
    </div>
  )
}

/** Öğrencinin kendi belgesini mevcut yetkili uçtan indirir. */
export function DefterFileLink({ doc }: { doc: Doc }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function save() {
    if (busy) return
    setBusy(true)
    setError(false)
    try { await download('/api/documents/' + doc.id, doc.original_name) }
    catch { setError(true) }
    finally { setBusy(false) }
  }
  return (
    <div className="defter-download">
      <button className="defter-file-link" type="button" disabled={busy} title="PDF’yi indir" onClick={save}>
        {doc.original_name}<span aria-hidden="true">↓</span>
      </button>
      {error && <p className="error small" role="alert">PDF indirilemedi. Tekrar dene.</p>}
    </div>
  )
}

/** Staj defterini yükleme ve hocaya gönderme kartı. */
export function DefterUpload({ app, onChange, title = 'Staj defteri ekle', samples = false, embedded = false }: {
  app: Application
  onChange: (a: Application) => void
  title?: string
  samples?: boolean
  embedded?: boolean
}) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState<'upload' | 'submit' | null>(null)
  const doc = app.documents.find((d) => d.kind === 'defter' && d.active)

  const revision = [...app.events].reverse().find((event) => event.to_status === 'defter_duzeltme_istendi')
  const needsReplacement = app.status === 'defter_duzeltme_istendi' && !!revision &&
    (!doc || new Date(doc.uploaded_at) <= new Date(revision.created_at))

  async function upload(file: File) {
    if (pending) return
    if (!file.name.toLowerCase().endsWith('.pdf')) { setError('Tek bir PDF dosyası seç.'); return }
    setError('')
    setPending('upload')
    try {
      const body = new FormData()
      body.set('file', file)
      const res = await fetch('/api/applications/' + app.id + '/documents/defter', {
        method: 'POST', headers: { Authorization: 'Bearer ' + getToken() }, body,
      })
      const data = await res.json()
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Dosya yüklenemedi.')
      onChange(data)
    } catch (e) {
      setError((e as Error).message || 'Dosya yüklenemedi.')
    } finally { setPending(null) }
  }

  async function submit() {
    if (pending || needsReplacement || !doc) return
    setError('')
    setPending('submit')
    try {
      onChange(await api<Application>('/api/applications/' + app.id + '/defter/submit', { method: 'POST' }))
    } catch (e) {
      setError((e as Error).message)
    } finally { setPending(null) }
  }

  const canSubmit = !!doc && !needsReplacement
  const body = (
    <>
      {app.status === 'defter_duzeltme_istendi' && app.commission_note && <p className="note">Hocanın notu: {app.commission_note}</p>}
      <div className="defter-file-row">
        {doc && <div>
          <DefterFileLink doc={doc} />
          <p className="muted small">{needsReplacement ? 'Göndermeden önce düzeltilmiş PDF’yi yükle.'
            : 'Dosya hazır. İncelemeye göndermek için “Hocaya gönder”e bas.'}</p>
        </div>}
        <div className="defter-actions" style={{ marginInlineStart: 'auto' }}>
          <label className={'button defter-file-picker ' + (canSubmit ? 'secondary' : '')}>
            {pending === 'upload' ? 'Yükleniyor…' : doc ? 'PDF’yi değiştir' : 'PDF yükle'}
            <input type="file" aria-label={doc ? 'PDF’yi değiştir' : 'PDF yükle'} accept="application/pdf,.pdf" disabled={!!pending} onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void upload(file)
            }} />
          </label>
          {canSubmit && <button type="button" onClick={submit} disabled={!!pending}>
            {pending === 'submit' ? 'Gönderiliyor…' : app.status === 'defter_duzeltme_istendi' ? 'Düzeltilmiş defteri gönder' : 'Hocaya gönder'}
          </button>}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )

  return embedded ? body : (
    <section className="card defter-card" id={samples ? 'defter' : undefined}>
      <h2>{title}</h2>
      {samples && <DefterSamples />}
      {body}
    </section>
  )
}
