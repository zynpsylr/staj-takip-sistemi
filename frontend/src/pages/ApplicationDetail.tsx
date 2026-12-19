import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../App'
import { api, fmtDateTime, type Application } from '../api'
import { AiNotice, appTitle, docLabel, DocumentViewer, History, StatusBadge, Stepper } from '../components/common'
import { DEFTER_OPEN, DefterUpload } from '../components/DefterUpload'
import './ApplicationDetail.css'

const SICIL: Application['status'][] = [...DEFTER_OPEN, 'defter_incelemede', 'staj_onaylandi', 'aktarildi']

interface DefterSummary { pages: number; summary: string; source: string; can_refresh: boolean }

export default function ApplicationDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const [app, setApp] = useState<Application | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [signed, setSigned] = useState<File | null>(null)
  const [approving, setApproving] = useState(false)
  const [decision, setDecision] = useState<'approve' | 'revise' | null>(null)
  const [fixDocs, setFixDocs] = useState<number[]>([])
  const commission = user?.role === 'commission'
  const [summary, setSummary] = useState<DefterSummary | null>(null)
  const [summarizing, setSummarizing] = useState(false)

  useEffect(() => {
    setSummary(null)
    if (!commission || app?.status !== 'defter_incelemede') return
    let current = true
    setSummarizing(true)
    api<DefterSummary>(`/api/review/applications/${app.id}/defter-summary`)
      .then((s) => { if (current) setSummary(s) })
      .catch(() => {})
      .finally(() => { if (current) setSummarizing(false) })
    return () => { current = false }
  }, [commission, app?.id, app?.status])

  async function resummarize() {
    setError('')
    setSummarizing(true)
    try {
      setSummary(await api<DefterSummary>(`/api/review/applications/${id}/defter-summary`, { method: 'POST' }))
    } catch (e) {
      setError((e as Error).message)
    } finally { setSummarizing(false) }
  }

  useEffect(() => {
    if (app && window.location.hash === '#defter') document.getElementById('defter')?.scrollIntoView({ behavior: 'smooth' })
  }, [app?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api<Application>(`/api/applications/${id}`).then(setApp).catch((e) => setError(e.message))
  }, [id])

  async function act(path: string, body: object) {
    setError('')
    try {
      setApp(await api<Application>(`/api/review/applications/${id}/${path}`, { method: 'POST', body: JSON.stringify(body) }))
      setNote('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function transfer() {
    setError('')
    try {
      const [done] = await api<Application[]>('/api/review/transfer', { method: 'POST', body: JSON.stringify({ application_ids: [app!.id] }) })
      setApp(done)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function closeDecision() {
    setDecision(null)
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

  async function decideDefter() {
    if (approving) return
    setError('')
    setApproving(true)
    try {
      const path = decision === 'approve' ? 'defter/approve' : 'defter/request-revision'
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

  const studentDocs = app.documents.filter((d) => d.active && ['ek1', 'ek2', 'transkript'].includes(d.kind))
  const activeDefter = app.documents.find((d) => d.kind === 'defter' && d.active)
  return (
    <div className={'grid application-detail ' + (commission ? 'commission-detail' : 'student-detail')}>
      <header className="review-overview">
        <Link className="small" to="/">{commission ? "← Staj başvuruları" : "← Stajlarım"}</Link>
        <div className="review-title">
          <div><h1>{appTitle(app)}</h1><p className="muted small">{[app.student_no && 'No: ' + app.student_no, app.email].filter(Boolean).join(' · ')}</p></div>
          <div className="review-status"><StatusBadge status={app.status} student={!commission} />
            {app.submitted_at && <span className="muted small">Gönderim: {fmtDateTime(app.submitted_at)}</span>}
          </div>
        </div>
        <Stepper status={app.status} student={!commission} />
      </header>
      <section className="review-main">
        {commission && app.checks && <AiNotice checks={app.checks} />}
        {app.status === 'duzeltme_istendi' && (
          <div className="note">
            <strong>Komisyon notu:</strong> {app.commission_note}
            {!commission && <p><Link className="button" to={`/basvuru/${app.id}/adim`}>Düzelt ve yeniden gönder</Link></p>}
          </div>
        )}
        {app.status === 'taslak' && !commission && (
          <p className="info">Bu başvuru henüz gönderilmedi. <Link to={`/basvuru/${app.id}/adim`}>Tamamla ve gönder</Link></p>
        )}

        {!commission && DEFTER_OPEN.includes(app.status) && <DefterUpload app={app} onChange={setApp} samples />}

        {!commission && SICIL.includes(app.status) && (
          <p className="info">{app.sicil_received_at
            ? 'Sicil fişinin elden teslimi komisyon tarafından kaydedildi.'
            : 'Sicil fişini kapalı zarfla komisyona elden teslim et.'}</p>
        )}
        <div className="card review-documents">
          <h2>Belgeler</h2>
        <DocumentViewer
          docs={app.documents}
          kind={app.kind}
          appId={app.id}
          studentNo={app.student_no}
        />
        </div>
      </section>

      <aside className="review-sidebar">
        {commission && app.status === 'hoca_incelemesinde' && (
          <div className="card">
            {!decision && (
              <div className="row">
                <button onClick={() => setDecision('approve')}>Onayla</button>
                <button className="secondary" onClick={() => setDecision('revise')}>Düzeltme iste</button>
              </div>
            )}
            {decision === 'approve' && (
              <>
                <div className="add-file signed-file">
                  <label className="button secondary">
                    {signed ? 'İmzalı belgeyi değiştir' : 'İmzalı belgeyi ekle'}
                    <input type="file" accept=".pdf,.png,.jpg,.jpeg" hidden disabled={approving} onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (file) setSigned(file)
                    }} />
                  </label>
                  {signed && <span className="file-name">{signed.name}</span>}
                </div>
                <label>
                  Not (isteğe bağlı)
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
                </label>
                <p className="muted small">Belge ve not öğrenciye hem uygulamadan hem e-postayla gidecek.</p>
                <div className="row">
                  <button disabled={!signed || approving} title={signed ? undefined : 'Önce imzalı belgeyi ekle'} onClick={approve}>{approving ? 'Gönderiliyor…' : 'Onayla'}</button>
                  <button className="secondary" disabled={approving} onClick={closeDecision}>Vazgeç</button>
                </div>
              </>
            )}
            {decision === 'revise' && (
              <>
                <label>
                  Düzeltilecekler
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} autoFocus />
                </label>
                {studentDocs.map((d) => (
                  <label key={d.id} className="fix-doc">
                    <input type="checkbox" checked={fixDocs.includes(d.id)}
                      onChange={(e) => setFixDocs(e.target.checked ? [...fixDocs, d.id] : fixDocs.filter((i) => i !== d.id))} />
                    {docLabel(d.kind, app.kind)}
                  </label>
                ))}
                <p className="muted small">Mesaj öğrenciye hem uygulamadan hem e-postayla gidecek.</p>
                <div className="row">
                  <button disabled={!note.trim() || approving} onClick={requestRevision}>{approving ? 'Gönderiliyor…' : 'Gönder'}</button>
                  <button className="secondary" disabled={approving} onClick={closeDecision}>Vazgeç</button>
                </div>
              </>
            )}
          </div>
        )}
        {commission && app.status === 'onaylandi' && (
          <div className="card">
            <p>Onaylandı. <Link to="/staj-burosu">Staj Bürosu</Link> ekranından diğer onaylılarla birlikte gönderebilirsin.</p>
            <button className="secondary" onClick={() => {
              const n = prompt('Onayı geri alıp düzeltme iste. Öğrenciye not:')
              if (n) act('request-revision', { note: n })
            }}>Onayı geri al</button>
          </div>
        )}
        {commission && app.status === 'defter_incelemede' && (
          <div className="card">
            {!app.sicil_received_at && <p className="muted small">Onaydan önce sicil fişinin elden teslimini kaydet.</p>}
            {(summary || summarizing) && (
              <div className="defter-summary">
                <div className="row-between">
                  <strong>{summary?.source === 'yz' ? 'YZ özeti' : 'Özet'}{summary?.pages ? `, ${summary.pages} sayfa` : ''}</strong>
                  {summary?.can_refresh && <button type="button" className="link" disabled={summarizing} onClick={resummarize}>Yeniden özetle</button>}
                </div>
                <p>{summarizing ? 'Hazırlanıyor…' : summary?.summary}</p>
              </div>
            )}
            {!decision && (
              <div className="row">
                <button disabled={!app.sicil_received_at || !activeDefter} onClick={() => setDecision('approve')}>Stajı onayla</button>
                <button className="secondary" onClick={() => setDecision('revise')}>Düzeltme iste</button>
              </div>
            )}
            {decision && (
              <>
                <label>
                  {decision === 'approve' ? 'Not (isteğe bağlı)' : 'Düzeltilecekler'}
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={decision === 'approve' ? 2 : 4} autoFocus />
                </label>
                <p className="muted small">Mesaj öğrenciye hem uygulamadan hem e-postayla gidecek.</p>
                <div className="row">
                  <button disabled={approving || (decision === 'revise' && !note.trim())} onClick={decideDefter}>
                    {approving ? 'Gönderiliyor…' : decision === 'approve' ? 'Stajı onayla' : 'Gönder'}
                  </button>
                  <button className="secondary" disabled={approving} onClick={closeDecision}>Vazgeç</button>
                </div>
              </>
            )}
          </div>
        )}
        {commission && SICIL.includes(app.status) && (() => {
          return (
            <div className="card">
              <h2>Sicil fişi</h2>
              {app.sicil_received_at ? (
                <p className="muted small">Elden teslim kaydı: {fmtDateTime(app.sicil_received_at)}</p>
              ) : (
                <>
                  <p className="muted small">Kapalı zarf eline ulaştığında teslimi kaydet.</p>
                  <button type="button" className="secondary" onClick={() => act('sicil-received', {})}>
                    Elden teslim alındı
                  </button>
                </>
              )}
            </div>
          )
        })()}
        {commission && app.status === 'staj_onaylandi' && (
          <div className="card">
            <h2>Aktar</h2>
            <button onClick={transfer}>Danışmanlara aktar</button>
          </div>
        )}
        {error && <p className="error">{error}</p>}
        {app.events.some((e) => e.to_status !== 'taslak') && (
          <div className="card review-history">
            <h2>İşlem geçmişi</h2>
            <History app={app} student={!commission} newestFirst />
          </div>
        )}
      </aside>
    </div>
  )
}
