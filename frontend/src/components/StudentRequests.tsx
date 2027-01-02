import { useState } from 'react'
import { api, fmtDate, fmtDateTime, type Application, type RequestKind, type StudentRequest } from '../api'
import { DatePicker } from './DatePicker'
import { todayTR } from './DefterUpload'
import './StudentRequests.css'

const BUREAU = 'mfstaj@balikesir.edu.tr'
export const REQUEST_NAMES: Record<RequestKind, string> = {
  degisiklik: 'Değişiklik talebi', iptal: 'İptal talebi', rapor: 'Sağlık raporu',
}
const STATUS: Record<StudentRequest['status'], string> = {
  bekliyor: 'Komisyonun kararı bekleniyor', kabul: 'Kabul edildi', ret: 'Kabul edilmedi', geri_cekildi: 'Geri çekildi',
}
const OPEN: Application['status'][] = ['onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi', 'defter_bekleniyor']

export const pendingRequest = (a: Application) => a.requests.find((r) => r.status === 'bekliyor')

const range = (r: StudentRequest) => (r.start ? `${fmtDate(r.start)} – ${fmtDate(r.end)}` : '')

function RequestRow({ request: r }: { request: StudentRequest }) {
  return (
    <li>
      <strong>{REQUEST_NAMES[r.kind]}</strong>{r.start && <span> {range(r)}</span>}
      <div className="muted small">{STATUS[r.status]} · {fmtDateTime(r.resolved_at ?? r.created_at)}</div>
      {r.reason && <p>{r.reason}</p>}
      {r.response && <p className="note">Komisyon notu: {r.response}</p>}
    </li>
  )
}

/** Öğrencinin başvuru sayfasında: onaylı staj için değişiklik, iptal ve sağlık raporu. */
export function StudentRequests({ app, onChange }: { app: Application; onChange: (a: Application) => void }) {
  const [form, setForm] = useState<RequestKind | null>(null)
  const [reason, setReason] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const today = todayTR()
  const open = OPEN.includes(app.status)
  const waiting = pendingRequest(app)
  const choices: [RequestKind, string][] = []
  if (open && !waiting) {
    if (today < app.start_date) choices.push(['degisiklik', 'Değişiklik iste'])
    if (today >= app.start_date) choices.push(['rapor', 'Sağlık raporu bildir'])
    if (today <= app.end_date) choices.push(['iptal', 'Stajı iptal et'])
  }
  if (!choices.length && !app.requests.length) return null

  function show(kind: RequestKind | null) {
    setForm(kind)
    setReason('')
    setStart('')
    setEnd('')
    setFile(null)
    setError('')
  }

  async function run(work: () => Promise<Application>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      onChange(await work())
      show(null)
    } catch (e) {
      setError((e as Error).message)
    } finally { setBusy(false) }
  }

  const send = () => run(async () => {
    if (form !== 'rapor')
      return api<Application>(`/api/applications/${app.id}/requests`, { method: 'POST', body: JSON.stringify({ kind: form, reason }) })
    const body = new FormData()
    body.set('start', start)
    body.set('end', end)
    body.set('file', file!)
    return api<Application>(`/api/applications/${app.id}/reports`, { method: 'POST', body })
  })

  const ready = form === 'rapor' ? !!(start && end && file && start <= end) : !!reason.trim()
  const soon = form !== 'rapor' && (Date.parse(app.start_date) - Date.parse(today)) / 86_400_000 < 5

  const buttons = !form && choices.length > 0 && (
    <div className="request-choices">
      {choices.map(([kind, label]) => <button key={kind} type="button" className="secondary request-open" onClick={() => show(kind)}>{label}</button>)}
    </div>
  )
  // Talep yokken yalnızca küçük butonlar görünür; form tıklanınca açılır.
  if (!form && !app.requests.length) return <div className="requests">{buttons}</div>

  return (
    <div className="card requests">
      {app.requests.length > 0 && <h2>Taleplerin</h2>}
      {app.requests.length > 0 && <ul className="request-list">{app.requests.map((r) => <RequestRow key={r.id} request={r} />)}</ul>}
      {waiting && open && (
        <button type="button" className="secondary" disabled={busy}
          onClick={() => void run(() => api<Application>(`/api/applications/${app.id}/requests/${waiting.id}`, { method: 'DELETE' }))}>
          Talebi geri çek
        </button>
      )}
      {buttons}
      {form && (
        <form onSubmit={(e) => { e.preventDefault(); void send() }}>
          <h2>{REQUEST_NAMES[form]}</h2>
          {form === 'rapor' ? (
            <>
              <div className="request-dates">
                <DatePicker label="Raporun ilk günü" value={start} onChange={setStart} required />
                <DatePicker label="Raporun son günü" value={end} onChange={setEnd} required />
              </div>
              {start && end && start > end && <p className="error small">Son gün ilk günden önce olamaz.</p>}
              <div className="row">
                <label className="button secondary">
                  {file ? 'Değiştir' : 'Raporu ekle'}
                  <input type="file" accept=".pdf,.png,.jpg,.jpeg" hidden onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) setFile(f)
                  }} />
                </label>
                {file && <span className="file-name">{file.name}</span>}
              </div>
              <p className="muted small">Komisyon kabul ederse raporlu iş günleri stajdan sayılmaz, eksik günleri sonra tamamlarsın. Raporu staj bürosuna da e-postayla gönder: <a href={'mailto:' + BUREAU}>{BUREAU}</a></p>
            </>
          ) : (
            <>
              <label>{form === 'iptal' ? 'Neden iptal etmek istiyorsun?' : 'Ne değişecek, neden?'}
                <textarea rows={4} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)}
                  placeholder={form === 'degisiklik' ? 'Örneğin yeni tarih ya da yeni işyeri' : undefined} />
              </label>
              <p className="muted small">
                {form === 'degisiklik'
                  ? 'Kabul edilirse yeni formu imzalatıp başvurunu yeniden gönderirsin. Yeni onay gelmeden staja başlama.'
                  : 'Kabul edilirse staj iptal olur ve geri alınamaz.'}
                {' '}Stajdan en az 5 gün önce dilekçeyle fakülteye de bildir: <a href={'mailto:' + BUREAU}>{BUREAU}</a>
              </p>
              {soon && <p className="note">Stajın başlangıcına 5 günden az kaldı. Fakülteyi hemen ara ya da e-posta gönder.</p>}
            </>
          )}
          <div className="row request-send">
            <button type="button" className="secondary" disabled={busy} onClick={() => show(null)}>Vazgeç</button>
            <button type="submit" disabled={!ready || busy}>{busy ? 'Gönderiliyor…' : 'Komisyona gönder'}</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

/** Hocanın başvuru sayfasında: bekleyen talebin kararı ve geçmiş talepler. */
export function RequestDecision({ app, onChange }: { app: Application; onChange: (a: Application) => void }) {
  const waiting = pendingRequest(app)
  const [note, setNote] = useState('')
  const [end, setEnd] = useState(waiting?.suggested_end ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const past = app.requests.filter((r) => r.status !== 'bekliyor')

  async function decide(accept: boolean) {
    if (!waiting || busy) return
    setBusy(true)
    setError('')
    try {
      onChange(await api<Application>(`/api/review/applications/${app.id}/requests/${waiting.id}`, {
        method: 'POST',
        body: JSON.stringify({ accept, note: note.trim() || null, end_date: accept && waiting.kind === 'rapor' ? end || null : null }),
      }))
      setNote('')
    } catch (e) {
      setError((e as Error).message)
    } finally { setBusy(false) }
  }

  if (!app.requests.length) return null
  return (
    <>
      {waiting && (
        <div className="card decision-card requests">
          <h2>{REQUEST_NAMES[waiting.kind]}</h2>
          {waiting.reason && <p className="request-reason">{waiting.reason}</p>}
          {waiting.kind === 'rapor' && (
            <>
              <p>{range(waiting)} arası raporlu. Rapor Belgeler bölümünde. {waiting.missed_days ?? 0} iş günü stajdan sayılmaz.</p>
              <DatePicker label="Stajın yeni bitişi" value={end} onChange={setEnd} />
            </>
          )}
          {waiting.kind === 'degisiklik' && <p className="muted small">Kabul edersen başvuru öğrenciye döner. Öğrenci yeni formu imzalatıp gönderir, sen yeniden onaylarsın.</p>}
          {waiting.kind === 'iptal' && <p className="muted small">Kabul edersen staj iptal olur ve geri alınamaz.</p>}
          {app.bureau_state === 'gonderildi' && <p className="note">Bu staj büroya gönderilmişti. Kabul edersen sigorta kaydı için büroya da haber ver.</p>}
          <label>Öğrenciye not<textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="row decision-row">
            <button type="button" className="secondary" disabled={!note.trim() || busy} title={note.trim() ? undefined : 'Önce nedenini yaz'} onClick={() => void decide(false)}>Kabul etme</button>
            <button type="button" disabled={busy} onClick={() => void decide(true)}>{busy ? 'Kaydediliyor…' : 'Kabul et'}</button>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
      {past.length > 0 && (
        <div className="card requests">
          <h2>Sonuçlanan talepler</h2>
          <ul className="request-list">{past.map((r) => <RequestRow key={r.id} request={r} />)}</ul>
        </div>
      )}
    </>
  )
}
