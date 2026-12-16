import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDate, type Application } from '../api'
import { StatusBadge, Stepper } from '../components/common'
import { useAuth } from '../App'
import { draftKey } from './ApplicationWizard'

const FINISHED = ['staj_onaylandi', 'aktarildi']
const NOT_COUNTED = ['taslak', 'duzeltme_istendi']

/** Öğrencinin ana sayfası: 40 günlük ilerleme ve her başvurunun süreçteki yeri. */
export default function StudentHome() {
  const [apps, setApps] = useState<Application[] | null>(null)
  const { user } = useAuth()
  const localDraft = user ? localStorage.getItem(draftKey(user.id, 'yeni')) : null

  useEffect(() => {
    api<Application[]>('/api/applications').then(setApps)
  }, [])

  const list = apps ?? []
  const doneDays = list.filter((a) => FINISHED.includes(a.status)).reduce((s, a) => s + a.work_days, 0)
  const activeDays = list.filter((a) => !FINISHED.includes(a.status) && !NOT_COUNTED.includes(a.status)).reduce((s, a) => s + a.work_days, 0)
  const pct = (d: number) => `${Math.min(100, (d / 40) * 100)}%`

  const action = (a: Application) => {
    if (a.status === 'taslak') return { to: `/basvuru/${a.id}/adim`, label: 'Devam et' }
    if (a.status === 'duzeltme_istendi') return { to: `/basvuru/${a.id}/adim`, label: 'Düzelt ve gönder' }
    if (['imzali_belge_yuklendi', 'defter_bekleniyor', 'defter_duzeltme_istendi'].includes(a.status))
      return { to: `/basvuru/${a.id}#defter`, label: 'Defter ve sicil fişi' }
    return { to: `/basvuru/${a.id}`, label: 'Ayrıntılar' }
  }

  return (
    <div className="home">
      <div className="page-head">
        <h1>Stajlarım</h1>
        <Link className="button" to="/basvuru/yeni">+ Yeni başvuru</Link>
      </div>

      <section className="card progress-card">
        <div className="row-between">
          <strong>Zorunlu staj: 40 iş günü</strong>
          <span className="small muted">{doneDays} gün tamamlandı{activeDays > 0 && ` · ${activeDays} gün süreçte`}</span>
        </div>
        <div className="days-bar">
          <span className="done" style={{ width: pct(doneDays) }} />
          <span className="active" style={{ width: pct(activeDays) }} />
        </div>
        <div className="days-legend small muted">
          <span><i className="done" /> Onaylanan</span>
          <span><i className="active" /> Başvurusu yapılan</span>
          <span>İki staj: 20 + 20 iş günü</span>
        </div>
      </section>

      {localDraft && (
        <p className="info">
          Yarım kalmış yeni bir başvuru taslağın var. <Link to="/basvuru/yeni">Kaldığın yerden devam et</Link>
        </p>
      )}
      {apps === null && <p>Yükleniyor…</p>}
      {apps?.length === 0 && !localDraft && (
        <div className="card empty-state">
          <p><strong>Henüz başvurun yok.</strong></p>
          <p className="muted">Staj yerini bulduysan yeni başvuru başlat: formları ekranda doldurup indirirsin, imzalatıp yüklersin.</p>
          <Link className="button" to="/basvuru/yeni">Başvuruya başla</Link>
        </div>
      )}
      {list.map((a) => {
        const act = action(a)
        return (
          <div key={a.id} className="card app-card">
            <div className="row-between">
              <div>
                <strong className="app-title">{a.company_name || 'İşyeri henüz yazılmadı'}</strong>
                <div className="muted small">
                  {a.internship_no}. staj · {a.kind === 'yaz' ? 'Yaz stajı' : 'Dönem içi staj'} · {fmtDate(a.start_date)} – {fmtDate(a.end_date)} · {a.work_days} iş günü
                </div>
              </div>
              <StatusBadge status={a.status} />
            </div>
            <Stepper status={a.status} />
            {['duzeltme_istendi', 'defter_duzeltme_istendi'].includes(a.status) && a.commission_note && (
              <p className="note">Hocanın notu: {a.commission_note}</p>
            )}
            <div className="app-actions">
              <Link className={`button ${['taslak', 'duzeltme_istendi'].includes(a.status) ? '' : 'secondary'}`} to={act.to}>{act.label}</Link>
            </div>
          </div>
        )
      })}
    </div>
  )
}
