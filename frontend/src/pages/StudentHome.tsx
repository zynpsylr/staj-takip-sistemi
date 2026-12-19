import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDate, type Application, type Status } from '../api'
import { appTitle, nextStep, StatusBadge, Stepper, studentPhase } from '../components/common'
import { DEFTER_OPEN } from '../components/DefterUpload'
import { useAuth } from '../App'
import { draftKey } from './ApplicationWizard'
import './StudentHome.css'

const SGK_URL = 'https://www.turkiye.gov.tr/sosyal-guvenlik-4a-ise-giris-cikis-bildirgesi'
const DONE: Status[] = ['staj_onaylandi', 'aktarildi']
const PRE_START_STATES: Status[] = ['onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi']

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

function getHint(a: Application, action: Action | undefined, today: string) {
  if (['duzeltme_istendi', 'defter_duzeltme_istendi'].includes(a.status) && a.commission_note)
    return a.commission_note
  if (action?.external) return 'Sigorta girişini doğrulamadan staja başlama.'
  if (action?.label === 'Defter yükle') return 'Sicil fişini kapalı zarfla elden teslim et.'
  if (PRE_START_STATES.includes(a.status)) {
    if (a.start_date && today < a.start_date) return 'Staj henüz başlamadı.'
    if (a.end_date && today <= a.end_date) return 'Defter yükleme staj bitince öne çıkar.'
    return ''
  }
  if (a.status === 'defter_bekleniyor' && a.end_date && today <= a.end_date)
    return 'Staj bitince defterini yükle.'
  if (a.status === 'aktarildi' || a.status === 'taslak') return ''
  return nextStep(a.status)
}

/** Kartın solundaki yuvarlak: şirket adının baş harfleri. */
function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toLocaleUpperCase('tr')).join('') || 'YB'
}

function phaseBadge(status: Status) {
  if (status === 'taslak') return null
  if (DONE.includes(status)) return <span className="badge badge-phase-done">Tamamlandı</span>
  return <span className="badge badge-phase">{studentPhase(status)} aşamasında</span>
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
    if (!user || !confirm('Taslak silinsin mi?')) return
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
  const rank = (a: Application) => DONE.includes(a.status) ? 2 : getAction(a, today) ? 0 : 1
  const list = [...(apps ?? [])].sort((a, b) => rank(a) - rank(b) || b.id - a.id)

  return (
    <div className="home student-home">
      <div className="page-head">
        <h1>Stajlarım</h1>
        <Link className="button" to="/basvuru/yeni">+ Yeni başvuru</Link>
      </div>
      {error && <p className="error" role="alert">{error} <button type="button" className="link small" onClick={load}>Tekrar dene</button></p>}
      {!apps && !error && <p className="muted" role="status">Başvurular yükleniyor…</p>}
      {apps?.length === 0 && !localDraft && (
        <div className="empty-state"><h2>Henüz başvurun yok</h2>
          <Link className="button" to="/basvuru/yeni">Başvuruya başla</Link>
        </div>
      )}
      {(localDraft || list.length > 0) && <ul className="student-cards" aria-label="Stajlarım">
        {localDraft && (
          <li className="student-card">
            <span className="avatar avatar-draft" aria-hidden="true">YB</span>
            <div className="student-card-title">
              <Link to="/basvuru/yeni">Yeni başvuru</Link>
              <span className="muted small">Bu cihazdaki taslak</span>
            </div>
            <div className="student-card-badges"><span className="badge badge-taslak">Taslak</span></div>
            <div className="student-progression"><Stepper status="taslak" student compact /></div>
            <div className="student-actions">
              <Link className="button" to="/basvuru/yeni">Devam et</Link>
              <button type="button" className="danger-outline" onClick={() => void removeDraft(null)}>Taslağı sil</button>
            </div>
          </li>
        )}
        {list.map((a) => {
          const action = getAction(a, today)
          const hint = getHint(a, action, today)
          const done = DONE.includes(a.status)
          return (
            <li key={a.id} className="student-card">
              <span className={`avatar ${a.status === 'taslak' ? 'avatar-draft' : done ? 'avatar-done' : ''}`} aria-hidden="true">
                {initials(a.company_name || 'Yeni başvuru')}
              </span>
              <div className="student-card-title">
                <Link to={'/basvuru/' + a.id}>{a.company_name ? appTitle(a) : 'Yeni başvuru'}</Link>
                <span className="muted small">{a.kind === 'yaz' ? 'Yaz stajı' : 'Dönem içi staj'} · {a.work_days} iş günü</span>
                {a.start_date && <span className="date-chip">{fmtDate(a.start_date)} – {fmtDate(a.end_date)}</span>}
              </div>
              <div className="student-card-badges">
                {phaseBadge(a.status)}
                {a.status === 'aktarildi' ? <span className="badge badge-obs">OBS not girişi bekleniyor</span>
                  : a.status === 'taslak' ? <span className="badge badge-taslak">Taslak</span> : <StatusBadge status={a.status} student />}
              </div>
              <div className="student-progression">
                <Stepper status={a.status} student compact />
                {hint && <p className="student-status-hint">{hint}</p>}
              </div>
              <div className="student-actions">
                {action?.external ? <a href={action.to} className="button" target="_blank" rel="noreferrer">{action.label}</a>
                  : action ? <Link to={action.to} className="button">{action.label}</Link>
                  : <Link to={'/basvuru/' + a.id} className="button secondary">Detayları görüntüle</Link>}
                {a.status === 'taslak' && <button type="button" className="danger-outline" onClick={() => void removeDraft(a)}>Taslağı sil</button>}
              </div>
            </li>
          )
        })}
      </ul>}
    </div>
  )
}
