import { ViewSwitch } from '../components/ViewSwitch'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, fmtDate, type Application, type Status } from '../api'
import { StatusBadge } from '../components/common'
import CompletedInternships from './CompletedInternships'
import './CommissionHome.css'

/** Hocanın bakması gereken durumlar. */
const AWAITING: Status[] = ['hoca_incelemesinde', 'defter_incelemede']
/** Biten stajlar burada değil, Tamamlananlar sekmesinde görünür. */
const DONE: Status[] = ['staj_onaylandi', 'aktarildi']

/** Hocanın ana sayfası: başvurular ve tamamlanan stajlar arasında anahtarla geçilir. */
export default function CommissionHome() {
  const [params, setParams] = useSearchParams()
  const completed = params.get('sekme') === 'tamamlananlar'
  const [counts, setCounts] = useState('')
  const switcher = (
    <ViewSwitch label="Başvuru görünümü" options={[{ label: 'Başvurular', active: !completed, onSelect: () => setParams({}) }, { label: 'Tamamlananlar', active: completed, onSelect: () => setParams({ sekme: 'tamamlananlar' }) }]} />
  )
  return (
    <div className="commission-home">
      <div className="page-head">
        <div>
          <h1>Staj başvuruları</h1>
          {!completed && counts && <p className="muted page-counts">{counts}</p>}
        </div>
      </div>
      {completed ? <CompletedInternships switcher={switcher} /> : <ApplicationList switcher={switcher} onCounts={setCounts} />}
    </div>
  )
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toLocaleUpperCase('tr')).join('')
const meta = (a: Application) => [a.company_name, a.start_date && `${fmtDate(a.start_date)} – ${fmtDate(a.end_date)}`, `${a.work_days} iş günü`].filter(Boolean).join(' · ')

/** Öğrenci düzeltip yeniden gönderdiyse sarı noktalı etiket; notu varsa üzerine gelince görünür. */
function resubmitPill(a: Application) {
  const last = a.events?.[a.events.length - 1]
  if (!last || a.status !== 'hoca_incelemesinde' || last.from_status !== 'duzeltme_istendi') return null
  const note = last.note?.startsWith('Öğrenci notu: ') ? last.note.slice(14) : null
  return (
    <span className="pill pill-back" title={note ?? undefined}>
      <i className="dot-yellow" aria-hidden="true" />Düzeltilip geri geldi{note && ' · öğrenci notu var'}
    </span>
  )
}

/** Ön kontrolün kısa sonucu: yalnızca dikkat gerektiğinde görünür. */
function checkPill(a: Application) {
  if (a.status === 'defter_incelemede') return <span className="pill pill-info">Defter yüklendi</span>
  const checks = a.checks ?? []
  const warnings = checks.filter((c) => c.result === 'uyari').length
  if (warnings) return <span className="pill pill-warn">⚠ Ön kontrolde {warnings} uyarı</span>
  if (checks.some((c) => c.result === 'bilinmiyor')) return <span className="pill pill-warn">⚠ Ön kontrol tamamlanmadı</span>
  return null
}

function ApplicationList({ switcher, onCounts }: { switcher: ReactNode; onCounts: (text: string) => void }) {
  const [apps, setApps] = useState<Application[]>([])
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [version, reload] = useState(0)
  const refresh = useCallback(() => { setLoading(true); reload((n) => n + 1) }, [])

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const p = new URLSearchParams()
        if (q.trim()) p.set('q', q.trim())
        const rows = await api<Application[]>('/api/review/applications?' + p, { signal: controller.signal })
        if (!controller.signal.aborted) { setApps(rows); setListError('') }
      } catch {
        if (!controller.signal.aborted) { setApps([]); setListError('Başvurular yüklenemedi.') }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, q.trim() ? 230 : 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [q, version])

  const open = apps.filter((a) => !DONE.includes(a.status))
  const awaiting = open.filter((a) => AWAITING.includes(a.status))
  const inProgress = open.filter((a) => !AWAITING.includes(a.status))

  useEffect(() => {
    if (loading || q.trim()) return
    onCounts([awaiting.length && `${awaiting.length} başvuru incelemeni bekliyor`, `toplam ${open.length} başvuru`].filter(Boolean).join(' · '))
  }, [loading, q, open.length, awaiting.length, onCounts])

  return (
    <div className="application-list">
      <div className="commission-toolbar">
        <div className="commission-switcher">{switcher}</div>
        <label className="search-box">
          <svg aria-hidden="true" viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>
          <input type="search" aria-label="Başvurularda ara" placeholder="Öğrenci, numara veya firma ara" value={q} onChange={(e) => { setQ(e.target.value); setLoading(true) }} />
        </label>
      </div>
      {loading && <p className="muted" role="status">Başvurular yükleniyor…</p>}
      {!loading && listError && <p className="error">{listError} <button type="button" className="link small" onClick={refresh}>Tekrar dene</button></p>}
      {!loading && !listError && !open.length && <p className="muted">{q.trim() ? 'Aramana uygun başvuru yok.' : 'Henüz başvuru yok.'}</p>}

      {!loading && awaiting.length > 0 && (
        <section className="home-section">
          <h2 className="section-label">İncelemeni bekleyenler · {awaiting.length}</h2>
          <div className="await-list">
            {awaiting.map((a) => (
              <div key={a.id} className="await-card">
                <span className="avatar" aria-hidden="true">{initials(a.full_name)}</span>
                <div className="row-main">
                  <div className="row-title-line"><Link to={`/basvuru/${a.id}`} className="row-title">{a.full_name}</Link><span className="muted">{a.student_no}</span></div>
                  <p className="muted row-sub">{meta(a)}</p>
                  {(resubmitPill(a) || checkPill(a)) && <div className="pill-row">{resubmitPill(a)}{checkPill(a)}</div>}
                </div>
                <span className="muted row-date">{fmtDate(a.created_at)}</span>
                <Link to={`/basvuru/${a.id}`} className="button small-button">İncele →</Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {!loading && inProgress.length > 0 && (
        <section className="home-section">
          <h2 className="section-label">Süreçte · {inProgress.length}</h2>
          <ul className="row-list">
            {inProgress.map((a) => (
              <li key={a.id}>
                <span className="avatar" aria-hidden="true">{initials(a.full_name)}</span>
                <div className="row-main">
                  <div className="row-title-line">
                    <Link to={`/basvuru/${a.id}`} className="row-title">{a.full_name}</Link>
                    <span className="muted">{a.student_no}</span>
                    <StatusBadge status={a.status} />
                  </div>
                  <p className="muted row-sub">{meta(a)}</p>
                </div>
                <span className="muted row-date">{fmtDate(a.created_at)}</span>
                <Link to={`/basvuru/${a.id}`} className="details-link">Detaylar →</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
