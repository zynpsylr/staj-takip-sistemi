import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDate, type Application, type Status } from '../api'
import { nextStep, STUDENT_PHASE_TITLES, studentPhaseIndex } from '../components/common'
import { pendingRequest, REQUEST_NAMES } from '../components/StudentRequests'
import { DEFTER_OPEN } from '../components/DefterUpload'
import { useAuth } from '../App'
import { draftKey } from './ApplicationWizard'
import './StudentHome.css'

const SGK_URL = 'https://www.turkiye.gov.tr/sosyal-guvenlik-4a-ise-giris-cikis-bildirgesi'
const DONE: Status[] = ['staj_onaylandi', 'aktarildi']
/** Geçmişte görünenler: tamamlanan ve iptal edilen stajlar. */
const CLOSED: Status[] = [...DONE, 'iptal_edildi']
const PRE_START_STATES: Status[] = ['onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi']
/** Öğrencinin "Staj" adımı: bu adımda hem SGK hem defter yükleme düğmesi görünür. */
const STAJ_STEP: Status[] = [...PRE_START_STATES, 'defter_bekleniyor']

type Action = { to: string; label: string; external?: boolean }

function getAction(a: Application, today: string): Action | undefined {
  const detail = '/basvuru/' + a.id
  if (a.status === 'taslak') return { to: detail + '/adim', label: 'Devam et' }
  if (a.status === 'duzeltme_istendi') return { to: detail + '/adim', label: 'Düzelt' }
  if (a.status === 'defter_duzeltme_istendi') return { to: detail + '#defter', label: 'Defteri düzelt' }
  if (DEFTER_OPEN.includes(a.status) && a.end_date && a.end_date < today)
    return { to: detail + '#defter', label: 'Defter yükle' }
  if (!a.abroad && PRE_START_STATES.includes(a.status) && a.start_date && today <= a.start_date)
    return { to: SGK_URL, label: 'SGK girişini kontrol et', external: true }
}

/** Yalnızca öğrencinin bir şey yapması gereken uyarılar; aşamayı tekrar eden yazılar yok (aşama çubuğunda görünüyor). */
function getHint(a: Application, action: Action | undefined) {
  if (['duzeltme_istendi', 'defter_duzeltme_istendi'].includes(a.status))
    return a.commission_note || nextStep(a.status)
  if (action?.external) return 'Sigorta girişini doğrulamadan staja başlama.'
  return ''
}

const kindLabel = (a: Pick<Application, 'kind'>) => (a.kind === 'yaz' ? 'Yaz stajı' : 'Dönem içi staj')
const dates = (a: Application) => (a.start_date ? ` · ${fmtDate(a.start_date)} – ${fmtDate(a.end_date)}` : '')
const TOTAL = STUDENT_PHASE_TITLES.length

/** 5 parçalı süreç çubuğu: biten adımlar koyu, şu anki açık, kalanlar gri. */
function Segments({ status, mini = false }: { status: Status; mini?: boolean }) {
  const idx = studentPhaseIndex(status)
  const finished = DONE.includes(status)
  return (
    <div className={`segments ${mini ? 'mini' : ''}`} aria-hidden={mini || undefined}>
      {STUDENT_PHASE_TITLES.map((t, i) => {
        const state = finished || i < idx ? 'on' : i === idx ? (mini ? 'on' : 'now') : ''
        return mini ? <span key={t} className={state} /> : (
          <div key={t} className={`segment ${state}`} aria-current={state === 'now' ? 'step' : undefined}>
            <span /><small>{state === 'on' && '✓ '}{t}</small>
          </div>
        )
      })}
    </div>
  )
}

function ActionButton({ action, fallback }: { action?: Action; fallback: string }) {
  if (action?.external) return <a href={action.to} className="button" target="_blank" rel="noreferrer">{action.label} →</a>
  if (action) return <Link to={action.to} className="button">{action.label} →</Link>
  return <Link to={fallback} className="details-link">Detaylar →</Link>
}

function DeleteButton({ onDelete }: { onDelete: () => void }) {
  return <button type="button" className="button danger-outline" onClick={onDelete}>Sil</button>
}

export default function StudentHome() {
  const [apps, setApps] = useState<Application[] | null>(null)
  const [error, setError] = useState('')
  const { user } = useAuth()
  const [localDraft, setLocalDraft] = useState(() => !!(user && localStorage.getItem(draftKey(user.id, 'yeni'))))

  const load = () => {
    setError('')
    void api<Application[]>('/api/applications').then(setApps).catch(() => setError('Başvurular yüklenemedi.'))
  }
  useEffect(load, [])

  async function removeDraft(a: Application | null) {
    if (!user) return
    if (!a) {
      localStorage.removeItem(draftKey(user.id, 'yeni'))
      setLocalDraft(false)
      return
    }
    try {
      await api('/api/applications/' + a.id, { method: 'DELETE' })
      localStorage.removeItem(draftKey(user.id, a.id))
      load()
    } catch (e) { setError((e as Error).message) }
  }

  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const all = apps ?? []
  const drafts = all.filter((a) => a.status === 'taslak').sort((a, b) => b.id - a.id)
  const history = all.filter((a) => CLOSED.includes(a.status)).sort((a, b) => b.id - a.id)
  const ongoing = all.filter((a) => a.status !== 'taslak' && !CLOSED.includes(a.status)).sort((a, b) => b.id - a.id)
  const draftCount = drafts.length + (localDraft ? 1 : 0)

  return (
    <div className="home student-home">
      <div className="page-head">
        <h1>Stajlarım</h1>
        <Link className="button secondary new-app" to="/basvuru/yeni">+ Yeni başvuru</Link>
      </div>
      {error && <p className="error" role="alert">{error} <button type="button" className="link small" onClick={load}>Tekrar dene</button></p>}
      {!apps && !error && <p className="muted" role="status">Başvurular yükleniyor…</p>}
      {apps?.length === 0 && !localDraft && (
        <div className="empty-state"><h2>Henüz başvurun yok</h2>
          <Link className="button" to="/basvuru/yeni">Başvuruya başla</Link>
        </div>
      )}

      {ongoing.map((a) => {
        const action = getAction(a, today)
        const hint = getHint(a, action)
        const request = pendingRequest(a)
        return (
          <section key={a.id} className="ongoing-card">
            <div className="ongoing-head">
              <div>
                <p className="eyebrow">Devam eden staj</p>
                <h2><Link to={'/basvuru/' + a.id}>{a.company_name || kindLabel(a)}</Link></h2>
                <p className="muted">{kindLabel(a)} · {a.work_days} iş günü{dates(a)}</p>
              </div>
              <div className="ongoing-actions">
                {STAJ_STEP.includes(a.status) ? (
                  <>
                    {!a.abroad && <a href={SGK_URL} className="button" target="_blank" rel="noreferrer">SGK girişini kontrol et →</a>}
                    {DEFTER_OPEN.includes(a.status) && (
                      <Link to={'/basvuru/' + a.id + '#defter'} className={'button' + (a.abroad ? '' : ' secondary')}>Staj defterini yükle</Link>
                    )}
                    {a.abroad && !DEFTER_OPEN.includes(a.status) && <Link to={'/basvuru/' + a.id} className="details-link">Detaylar →</Link>}
                  </>
                ) : <ActionButton action={action} fallback={'/basvuru/' + a.id} />}
              </div>
            </div>
            <Segments status={a.status} />
            {hint && <p className="ongoing-hint"><span aria-hidden="true">⚠</span> {hint}</p>}
            {request && <p className="ongoing-hint">{REQUEST_NAMES[request.kind]}: komisyonun kararı bekleniyor.</p>}
          </section>
        )
      })}

      {draftCount > 0 && (
        <section className="home-section">
          <h2 className="section-label">Taslaklar</h2>
          <ul className="row-list">
            {localDraft && (
              <li>
                <div className="row-main">
                  <Link to="/basvuru/yeni" className="row-title">Yeni başvuru taslağı</Link>
                  <div className="row-meta"><span className="muted">Bu cihazda</span><Segments status="taslak" mini /><span className="muted">1 / {TOTAL} · {STUDENT_PHASE_TITLES[0]}</span></div>
                </div>
                <div className="row-actions">
                  <Link className="button small-button" to="/basvuru/yeni">Devam et</Link>
                  <DeleteButton onDelete={() => void removeDraft(null)} />
                </div>
              </li>
            )}
            {drafts.map((a) => (
              <li key={a.id}>
                <div className="row-main">
                  <Link to={'/basvuru/' + a.id + '/adim'} className="row-title">{a.company_name || `${kindLabel(a)} taslağı`}</Link>
                  <div className="row-meta"><span className="muted">{a.work_days} iş günü</span><Segments status={a.status} mini /><span className="muted">1 / {TOTAL} · {STUDENT_PHASE_TITLES[0]}</span></div>
                </div>
                <div className="row-actions">
                  <Link className="button small-button" to={'/basvuru/' + a.id + '/adim'}>Devam et</Link>
                  <DeleteButton onDelete={() => void removeDraft(a)} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {history.length > 0 && (
        <section className="home-section">
          <h2 className="section-label">Geçmiş</h2>
          <ul className="row-list">
            {history.map((a) => (
              <li key={a.id}>
                <div className="row-main">
                  <div className="row-title-line">
                    <Link to={'/basvuru/' + a.id} className="row-title">{a.company_name || kindLabel(a)}</Link>
                    {a.status === 'iptal_edildi'
                      ? <span className="badge badge-iptal_edildi">İptal edildi</span>
                      : <span className="badge badge-phase-done">✓ Tamamlandı</span>}
                  </div>
                  <p className="muted row-sub">{kindLabel(a)} · {a.work_days} iş günü{dates(a)}</p>
                </div>
                <div className="row-actions"><Link to={'/basvuru/' + a.id} className="details-link">Detaylar →</Link></div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
