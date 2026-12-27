import { useState, type ReactNode } from 'react'
import { api, download, fmtDate, getToken, type Application, type Doc, type Status } from '../api'

/** Öğrencinin defter yükleyebildiği aşamalar. */
export const DEFTER_OPEN: Status[] = ['onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi', 'defter_bekleniyor', 'defter_duzeltme_istendi']

/** Türkiye saatiyle bugünün tarihi (YYYY-AA-GG). */
export const todayTR = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

/** Defterin açıldığı gün: stajın bitimine 1 gün kala (YYYY-AA-GG). */
export const defterOpens = (end: string) => {
  const d = new Date(end + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/** Defter stajın bitimine 1 gün kala açılır; hocanın düzeltme istediği defter her zaman yenilenir. */
export const defterLocked = (app: Pick<Application, 'status' | 'end_date'>) =>
  app.status !== 'defter_duzeltme_istendi' && !!app.end_date && defterOpens(app.end_date) > todayTR()

/** Defter ve sicil fişi şablonları (bölümün güncel Word dosyalarından PDF'ye çevrildi): tarayıcının PDF görüntüleyicisinde açılır (indirme oradan yapılır). */
const SAMPLES = [
  ['Defter kapağı', '/ornekler/staj-defteri-kapagi.pdf'],
  ['Defter sayfası', '/ornekler/staj-defteri-sayfasi.pdf'],
  ['Staj sicil fişi', '/ornekler/staj-sicil-fisi.pdf'],
]

/** Şablonun tamamı görünsün diye sayfa sığdırılarak açılır. */
const viewerSrc = (href: string) => `${href}#view=Fit&navpanes=0`

export function DefterSamples({ actions }: { actions?: ReactNode } = {}) {
  const [sel, setSel] = useState<string | null>(null)
  const current = SAMPLES.find(([, href]) => href === sel)
  return (
    <div className="template-viewer">
      <div className="template-row">
        <div className="doc-tabs">
          {SAMPLES.map(([label, href]) => (
            <button key={href} type="button" className={sel === href ? 'on' : ''} onClick={() => setSel(sel === href ? null : href)}>{label}</button>
          ))}
        </div>
        {actions}
      </div>
      {current && (
        <div className="doc-frame">
          <iframe title={current[0]} src={viewerSrc(current[1])} />
        </div>
      )}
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

  const locked = defterLocked(app)
  const canSubmit = !!doc && !needsReplacement && !locked
  const actions = (
        <div className="defter-actions" style={{ marginInlineStart: 'auto' }}>
          <label className={'button defter-file-picker ' + (canSubmit ? 'secondary' : '')}>
            {pending === 'upload' ? 'Yükleniyor…' : doc ? 'Defteri değiştir' : 'Defteri yükle'}
            <input type="file" aria-label={doc ? 'Defteri değiştir' : 'Defteri yükle'} accept="application/pdf,.pdf" disabled={!!pending} onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void upload(file)
            }} />
          </label>
          {canSubmit && <button type="button" onClick={submit} disabled={!!pending}>
            {pending === 'submit' ? 'Gönderiliyor…' : app.status === 'defter_duzeltme_istendi' ? 'Düzeltilmiş defteri gönder' : 'Hocaya gönder'}
          </button>}
        </div>
  )
  const body = (
    <>
      {app.status === 'defter_duzeltme_istendi' && app.commission_note && <p className="note">Hocanın notu: {app.commission_note}</p>}
      {(doc || !samples) && <div className="defter-file-row">
        {doc && <div>
          <DefterFileLink doc={doc} />
        </div>}
        {!samples && actions}
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )

  if (samples && !embedded) {
    // Öğrenci sayfası: şablonlar üstte; altta dosya durumu ve hep görünen "Defteri yükle" + "Hocaya gönder" çifti
    return (
      <section className="card defter-card" id="defter">
        <h2>Staj defteri</h2>
        {app.status === 'defter_duzeltme_istendi' && app.commission_note && <p className="note">Hocanın notu: {app.commission_note}</p>}
        <p className="defter-label">Şablonlar</p>
        <DefterSamples />
        <div className="defter-submit">
          <div className="defter-status">
            {doc && <DefterFileLink doc={doc} />}
            {locked && !doc && app.end_date && <span className="muted">{fmtDate(defterOpens(app.end_date))} tarihinden itibaren yüklenir</span>}
          </div>
          <div className="defter-actions">
            <label className={'button secondary defter-file-picker' + (locked ? ' disabled' : '')} aria-disabled={locked}>
              {pending === 'upload' ? 'Yükleniyor…' : doc ? 'Defteri değiştir' : 'Defteri yükle'}
              <input type="file" aria-label={doc ? 'Defteri değiştir' : 'Defteri yükle'} accept="application/pdf,.pdf" disabled={!!pending || locked} onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void upload(file)
              }} />
            </label>
            <button type="button" onClick={submit} disabled={!canSubmit || !!pending || locked}>
              {pending === 'submit' ? 'Gönderiliyor…' : app.status === 'defter_duzeltme_istendi' ? 'Düzeltilmiş defteri gönder' : 'Hocaya gönder'}
            </button>
          </div>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    )
  }

  return embedded ? body : (
    <section className="card defter-card" id={samples ? 'defter' : undefined}>
      <h2>{title}</h2>
      {samples && <DefterSamples actions={actions} />}
      {body}
    </section>
  )
}
