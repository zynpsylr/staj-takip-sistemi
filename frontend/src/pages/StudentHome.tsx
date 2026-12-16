import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDate, fmtDateTime, type Application, type Notification } from '../api'
import { StatusBadge, Stepper } from '../components/common'
import { useAuth } from '../App'
import { draftKey } from './ApplicationWizard'

export default function StudentHome() {
  const [apps, setApps] = useState<Application[] | null>(null)
  const [notes, setNotes] = useState<Notification[]>([])
  const { user } = useAuth()
  const localDraft = user ? localStorage.getItem(draftKey(user.id, 'yeni')) : null

  useEffect(() => {
    api<Application[]>('/api/applications').then(setApps)
    api<Notification[]>('/api/notifications').then(setNotes)
  }, [])

  const totalDays = (apps ?? []).filter((a) => !['duzeltme_istendi', 'taslak'].includes(a.status)).reduce((s, a) => s + a.work_days, 0)

  return (
    <div className="grid">
      <section>
        <div className="row-between">
          <h1>Stajlarım</h1>
          <Link className="button" to="/basvuru/yeni">Yeni başvuru</Link>
        </div>
        <p className="muted">Mezuniyet için 40 iş günü gerekir. Başvurulardaki toplam: {totalDays} gün.</p>
        {localDraft && (
          <p className="info">
            Yarım kalmış yeni bir başvuru taslağın var. <Link to="/basvuru/yeni">Kaldığın yerden devam et</Link>
          </p>
        )}
        {apps === null && <p>Yükleniyor…</p>}
        {apps?.length === 0 && <p>Henüz başvurun yok.</p>}
        {apps?.map((a) => (
          <Link key={a.id} to={a.status === 'taslak' ? `/basvuru/${a.id}/adim` : `/basvuru/${a.id}`} className="card card-link">
            <div className="row-between">
              <strong>{a.company_name || 'İşyeri henüz yazılmadı'}</strong>
              <StatusBadge status={a.status} />
            </div>
            <p className="muted">
              {a.internship_no}. staj · {fmtDate(a.start_date)} – {fmtDate(a.end_date)} · {a.work_days} iş günü
            </p>
            <Stepper status={a.status} />
            {a.status === 'taslak' && <p className="small"><span className="button secondary">Devam et</span></p>}
            {a.status === 'duzeltme_istendi' && a.commission_note && (
              <p className="note">Komisyon notu: {a.commission_note}</p>
            )}
          </Link>
        ))}
      </section>
      <aside>
        <h2>Bildirimler</h2>
        {notes.length === 0 && <p className="muted">Bildirim yok.</p>}
        <ul className="notes">
          {notes.map((n) => (
            <li key={n.id} className={n.read ? '' : 'unread'}>
              <div className="muted small">{fmtDateTime(n.created_at)}</div>
              {n.message}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  )
}
