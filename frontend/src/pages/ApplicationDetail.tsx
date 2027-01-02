import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useAuth } from '../App'
import { api, fmtDate, fmtDateTime, type Application } from '../api'
import { AiNotice, appTitle, CommissionBadge, DocumentViewer, History, StatusBadge, Stepper } from '../components/common'
import { RequestDecision, StudentRequests } from '../components/StudentRequests'
import { DEFTER_OPEN, DefterUpload, todayTR } from '../components/DefterUpload'
import { isAwaiting, nextInQueue, reviewQueue, waitingSince, warningCount } from '../reviewQueue'
import './ApplicationDetail.css'

const SICIL: Application['status'][] = [...DEFTER_OPEN, 'defter_incelemede', 'staj_onaylandi', 'aktarildi']


/** Sıradaki başvuruya geçilince not ve seçilen imzalı belge gibi alanlar sıfırdan başlar. */
export default function ApplicationDetail() {
  const { id } = useParams()
  return <Detail key={id} id={id!} />
}

/** Karar kaydedilince görünür: hoca listeye dönmeden sıradaki başvuruya geçer. */
function NextReview({ since, from }: { since: number; from: string }) {
  const [queue, setQueue] = useState<Application[] | null>(null)
  useEffect(() => {
    let active = true
    api<Application[]>('/api/review/applications')
      .then((apps) => { if (active) setQueue(reviewQueue(apps)) })
      .catch(() => {}) // karar kaydedildi; sıra alınamazsa listeye dönüş bağlantısı yeter
    return () => { active = false }
  }, [])
  // Liste uyarılara göre süzülmüşse önce o başvurularla devam et
  const warned = new URLSearchParams(from.split('?')[1]).has('uyari') ? queue?.filter(warningCount) : undefined
  const next = queue && nextInQueue(warned?.length ? warned : queue, since)
  return (
    <div className="card next-review" role="status">
      <p><strong>Kararın kaydedildi.</strong>{queue && (queue.length ? ` ${queue.length} başvuru daha incelemeni bekliyor.` : ' İncelemeni bekleyen başka başvuru yok.')}</p>
      {next && <p className="muted small">Sırada: {appTitle(next)}</p>}
      {next
        ? <Link className="button" to={`/basvuru/${next.id}`} state={{ from }}>Sıradaki başvuru →</Link>
        : <Link className="button secondary" to={from}>Listeye dön</Link>}
    </div>
  )
}

function Detail({ id }: { id: string }) {
  const { state } = useLocation()
  const { user } = useAuth()
  const [app, setApp] = useState<Application | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [signed, setSigned] = useState<File | null>(null)
  const [approving, setApproving] = useState(false)
  const [fixDocs, setFixDocs] = useState<number[]>([])
  const commission = user?.role === 'commission'
  const listUrl: string = (commission && state?.from) || '/'
  /** Başvuru açıldığında inceleme bekliyorduysa sıradaki yeri */
  const [queuedSince, setQueuedSince] = useState<number | null>(null)

  useEffect(() => {
    if (app && window.location.hash === '#defter') document.getElementById('defter')?.scrollIntoView({ behavior: 'smooth' })
  }, [app?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api<Application>(`/api/applications/${id}`).then((a) => {
      setApp(a)
      if (isAwaiting(a)) setQueuedSince(waitingSince(a))
    }).catch((e) => setError(e.message))
  }, [id])

  /** Hoca, elden gelen sicil fişini isterse tarayıp ekler. */
  async function uploadSicil(file: File) {
    setError('')
    const data = new FormData()
    data.append('file', file)
    try {
      setApp(await api<Application>(`/api/review/applications/${id}/sicil`, { method: 'POST', body: data }))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function act(path: string, body: object) {
    setError('')
    try {
      setApp(await api<Application>(`/api/review/applications/${id}/${path}`, { method: 'POST', body: JSON.stringify(body) }))
      setNote('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function closeDecision() {
    setNote('')
    setSigned(null)
    setFixDocs([])
    setError('')
  }

  async function requestRevision() {
    if (!note.trim() || approving) return
    setError('')
    setApproving(true)
    try {
      setApp(await api<Application>(`/api/review/applications/${id}/request-revision`, {
        method: 'POST', body: JSON.stringify({ note: note.trim(), document_ids: fixDocs }),
      }))
      closeDecision()
    } catch (e) {
      setError((e as Error).message)
    } finally { setApproving(false) }
  }

  async function decideDefter(kind: 'approve' | 'revise') {
    if (approving || (kind === 'revise' && !note.trim())) return
    setError('')
    setApproving(true)
    try {
      const path = kind === 'approve' ? 'defter/approve' : 'defter/request-revision'
      setApp(await api<Application>(`/api/review/applications/${id}/${path}`, {
        method: 'POST', body: JSON.stringify({ note: note.trim() || null }),
      }))
      closeDecision()
    } catch (e) {
      setError((e as Error).message)
    } finally { setApproving(false) }
  }

  /** Komisyonun imzaladığı belgeyle onaylar; belge öğrenciye e-postayla gider. */
  async function approve() {
    if (!signed || approving) return
    setError('')
    setApproving(true)
    try {
      const body = new FormData()
      body.set('file', signed)
      if (note.trim()) body.set('note', note.trim())
      setApp(await api<Application>(`/api/review/applications/${id}/approve`, { method: 'POST', body }))
      closeDecision()
    } catch (e) {
      setError((e as Error).message)
    } finally { setApproving(false) }
  }

  if (!app) return <p>{error || 'Yükleniyor…'}</p>

  const activeDefter = app.documents.find((d) => d.kind === 'defter' && d.active)
  return (
    <div className={'grid application-detail ' + (commission ? 'commission-detail' : 'student-detail')}>
      <header className="review-overview">
        <Link className="small" to={listUrl}>{commission ? "← Staj başvuruları" : "← Stajlarım"}</Link>
        <div className="review-title">
          <div><h1>{appTitle(app)}</h1><p className="muted small">{[app.student_no && 'No: ' + app.student_no, app.email].filter(Boolean).join(' · ')}</p></div>
          <div className="review-status">{commission ? <CommissionBadge app={app} /> : <StatusBadge status={app.status} student />}
            {app.submitted_at && <span className="muted small">Gönderim: {fmtDateTime(app.submitted_at)}</span>}
          </div>
        </div>
        {app.status !== 'iptal_edildi' && <Stepper status={app.status} student={!commission} />}
      </header>
      <section className="review-main">
        {commission && app.status === 'hoca_incelemesinde' && app.checks && <AiNotice checks={app.checks} />}
        {app.status === 'duzeltme_istendi' && (
          <div className="note">
            <strong>Komisyon notu:</strong> {app.commission_note}
            {!commission && <p><Link className="button" to={`/basvuru/${app.id}/adim`}>Düzelt ve yeniden gönder</Link></p>}
          </div>
        )}
        {app.status === 'taslak' && !commission && (
          <p className="info">Bu başvuru henüz gönderilmedi. <Link to={`/basvuru/${app.id}/adim`}>Tamamla ve gönder</Link></p>
        )}

        {!commission && ['onaylandi', 'buroya_gonderildi'].includes(app.status) && app.start_date > todayTR() && (
          <p className="info info-sm">Islak imzalı kabul formunun aslını bölüm sekreterliğine teslim et.</p>
        )}
        {!commission && SICIL.includes(app.status) && (
          <div className="info info-sm">
            {DEFTER_OPEN.includes(app.status) && (
              <p>Her iş günü için en az bir sayfa yaz (20 günlük stajda en az 20 sayfa). Her sayfa işyerince imzalı ve kaşeli olsun, 12 punto. Kapak ve sayfa şablonlarını kullan, defteri tek PDF olarak yükle.</p>
            )}
            <p>{app.sicil_received_at
              ? 'Sicil fişinin elden teslimi komisyon tarafından kaydedildi.'
              : 'Sicil fişini kapalı zarfla, kaşeli ve imzalı şekilde komisyona elden teslim et.'}</p>
            {DEFTER_OPEN.includes(app.status) && <p>Defter ve sicil fişi için son gün: <strong>{app.handover_deadline
              ? fmtDate(app.handover_deadline)
              : app.kind === 'yaz' ? 'güz yarıyılının ilk 30 günü' : 'sonraki yarıyılın ilk 30 günü'}</strong></p>}
          </div>
        )}

        {!commission && DEFTER_OPEN.includes(app.status) && <DefterUpload app={app} onChange={setApp} samples />}

        <div className="card review-documents">
          <h2>Belgeler</h2>
          {commission && app.status === 'hoca_incelemesinde' && (
        <div className="add-file signed-file doc-add">
          <label className="button secondary">
            {signed ? 'Değiştir' : `İmzalı ${app.kind === 'donem_ici' ? 'EK-1A' : 'EK-1'} ekle`}
            <input type="file" accept=".pdf,.png,.jpg,.jpeg" hidden disabled={approving} onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) setSigned(file)
            }} />
          </label>
          {signed && <span className="file-name">{signed.name}</span>}
        </div>
          )}
        <DocumentViewer
          docs={app.documents}
          kind={app.kind}
          appId={app.id}
          studentNo={app.student_no}
          summaryUrl={commission ? `/api/review/applications/${app.id}/defter-summary` : undefined}
        />
        </div>
      </section>

      <aside className="review-sidebar">
        {commission && queuedSince !== null && !isAwaiting(app) && <NextReview since={queuedSince} from={listUrl} />}
        {commission ? <RequestDecision key={app.requests.length} app={app} onChange={setApp} /> : <StudentRequests app={app} onChange={setApp} />}
        {commission && app.status === 'hoca_incelemesinde' && (
          <div className="card decision-card">
            <label>
              Öğrenciye not
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
            </label>
            <div className="row decision-row">
              <button className="secondary" disabled={!note.trim() || approving} onClick={requestRevision}>Düzeltme iste</button>
              <button disabled={!signed || approving} onClick={approve}>{approving ? 'Gönderiliyor…' : 'Onayla'}</button>
            </div>
          </div>
        )}
        {commission && app.status === 'onaylandi' && !isAwaiting(app) && (
          <div className="card">
            <p>Onaylandı. <Link to="/staj-burosu">Staj Bürosu</Link> ekranından diğer onaylılarla birlikte gönderebilirsin.</p>
            <button className="secondary" onClick={() => {
              const n = prompt('Onayı geri alıp düzeltme iste. Öğrenciye not:')
              if (n) act('request-revision', { note: n })
            }}>Onayı geri al</button>
          </div>
        )}
        {commission && app.status === 'defter_incelemede' && (
          <div className="card decision-card">
            {!app.sicil_received_at && <p className="muted small">Onaydan önce sicil fişinin elden teslimini kaydet.</p>}
            <label>
              Öğrenciye not
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
            </label>
            <div className="row decision-row">
              <button className="secondary" disabled={!note.trim() || approving} onClick={() => decideDefter('revise')}>Düzeltme iste</button>
              <button disabled={!app.sicil_received_at || !activeDefter || approving} onClick={() => decideDefter('approve')}>
                {approving ? 'Gönderiliyor…' : 'Stajı onayla'}
              </button>
            </div>
          </div>
        )}
        {commission && SICIL.includes(app.status) && (() => {
          return (
            <div className="card">
              <h2>Sicil fişi</h2>
              {app.sicil_received_at ? (
                <p className="muted small">Elden teslim kaydı: {fmtDateTime(app.sicil_received_at)}</p>
              ) : (
                <p className="muted small">Kapalı zarf eline ulaştığında teslimi kaydet.</p>
              )}
              <div className="sicil-actions">
                <button type="button" className={'secondary' + (app.sicil_received_at ? ' is-done' : '')} disabled={!!app.sicil_received_at}
                  onClick={() => act('sicil-received', {})}>{app.sicil_received_at ? '✓ Elden teslim alındı' : 'Elden teslim alındı'}</button>
                <label className="button secondary">
                  {app.documents.some((d) => d.kind === 'sicil' && d.active) ? 'Değiştir' : 'Ekle'}
                  <input type="file" accept="application/pdf,image/*" hidden
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadSicil(f) }} />
                </label>
              </div>
              <p className="muted small">Tarama isteğe bağlı; eklenirse Belgeler'de görünür.</p>
            </div>
          )
        })()}
        {error && <p className="error">{error}</p>}
        {app.events.some((e) => e.to_status !== 'taslak') && (
          <div className="card review-history">
            <h2>İşlem geçmişi</h2>
            <History app={app} student={!commission} />
          </div>
        )}
      </aside>
    </div>
  )
}
