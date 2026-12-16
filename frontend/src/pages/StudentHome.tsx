import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, fmtDate, type Application } from '../api'
import { StatusBadge, Stepper } from '../components/common'
import { useAuth } from '../App'
import { draftKey } from './ApplicationWizard'

/** Öğrencinin ana sayfası: başvuruları ve her birinin süreçteki yeri. */
export default function StudentHome() {
  const [apps, setApps] = useState<Application[] | null>(null)
  const { user } = useAuth()
  const navigate = useNavigate()
  const [localDraft, setLocalDraft] = useState(() => (user ? localStorage.getItem(draftKey(user.id, 'yeni')) : null))

  const load = () => api<Application[]>('/api/applications').then(setApps)
  useEffect(() => {
    load()
  }, [])

  async function removeDraft(a: Application | null) {
    if (!confirm('Taslak silinsin mi?') || !user) return
    if (a) {
      await api(`/api/applications/${a.id}`, { method: 'DELETE' })
      localStorage.removeItem(draftKey(user.id, a.id))
      load()
    } else {
      localStorage.removeItem(draftKey(user.id, 'yeni'))
      setLocalDraft(null)
    }
  }

  const action = (a: Application) => {
    if (a.status === 'taslak') return { to: `/basvuru/${a.id}/adim`, label: 'Devam et' }
    if (a.status === 'duzeltme_istendi') return { to: `/basvuru/${a.id}/adim`, label: 'Düzelt' }
    if (['imzali_belge_yuklendi', 'defter_bekleniyor', 'defter_duzeltme_istendi'].includes(a.status))
      return { to: `/basvuru/${a.id}#defter`, label: 'Staj defteri ekle', main: true }
    return { to: `/basvuru/${a.id}`, label: 'Aç' }
  }

  const list = apps ?? []

  return (
    <div className="home">
      <div className="page-head">
        <h1>Stajlarım</h1>
        <Link className="button" to="/basvuru/yeni">Yeni başvuru</Link>
      </div>

      {localDraft && (
        <div className="app-card draft" onClick={() => navigate('/basvuru/yeni')} role="link" tabIndex={0}>
          <div className="app-head">
            <div>
              <h2 className="app-title">Yeni başvuru</h2>
              <p className="app-meta">Kaydedilmemiş taslak</p>
            </div>
            <div className="app-actions">
              <button type="button" className="ghost" onClick={(e) => { e.stopPropagation(); removeDraft(null) }}>Sil</button>
              <Link className="button" to="/basvuru/yeni" onClick={(e) => e.stopPropagation()}>Devam et</Link>
            </div>
          </div>
        </div>
      )}
      {apps === null && <p className="muted">Yükleniyor…</p>}
      {apps?.length === 0 && !localDraft && (
        <div className="empty-state">
          <h2>Henüz başvurun yok</h2>
          <Link className="button" to="/basvuru/yeni">Başvuruya başla</Link>
        </div>
      )}
      {list.map((a) => {
        const act = action(a)
        const draft = ['taslak', 'duzeltme_istendi'].includes(a.status)
        return (
          <div key={a.id} className="app-card">
            <div className="app-head">
              <div>
                <h2 className="app-title">{a.company_name || 'Yeni başvuru'}</h2>
                <p className="app-meta">
                  {a.kind === 'yaz' ? 'Yaz stajı' : 'Dönem içi staj'}, {fmtDate(a.start_date)} – {fmtDate(a.end_date)}, {a.work_days} iş günü
                </p>
              </div>
              <div className="app-actions">
                <StatusBadge status={a.status} />
                {a.status === 'taslak' && <button type="button" className="ghost" onClick={() => removeDraft(a)}>Sil</button>}
                <Link className={`button ${draft || ('main' in act) ? '' : 'secondary'}`} to={act.to}>{act.label}</Link>
              </div>
            </div>
            <Stepper status={a.status} />
            {['duzeltme_istendi', 'defter_duzeltme_istendi'].includes(a.status) && a.commission_note && (
              <p className="note">{a.commission_note}</p>
            )}
          </div>
        )
      })}
    </div>
  )
}
