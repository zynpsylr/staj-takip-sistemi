import { ViewSwitch } from '../components/ViewSwitch'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { STATUS_LABELS, api, download, fmtDate, fmtDateTime, type Application, type Status } from '../api'
import { StatusBadge } from '../components/common'
import CompletedInternships from './CompletedInternships'
import './CommissionHome.css'

const PAGE_SIZE = 10
const PAGE_WINDOW = 5
const FILTERS: (Status | '')[] = ['', 'hoca_incelemesinde', 'duzeltme_istendi', 'onaylandi', 'defter_bekleniyor', 'defter_incelemede', 'defter_duzeltme_istendi', 'aktarildi']

/** Hocanın ana sayfası: başvurular ve tamamlanan stajlar arasında anahtarla geçilir. */
export default function CommissionHome() {
  const [params, setParams] = useSearchParams()
  const completed = params.get('sekme') === 'tamamlananlar'
  const switcher = (
    <ViewSwitch label="Başvuru görünümü" options={[{ label: 'Başvurular', active: !completed, onSelect: () => setParams({}) }, { label: 'Tamamlananlar', active: completed, onSelect: () => setParams({ sekme: 'tamamlananlar' }) }]} />
  )
  return (
    <div>
      <div className="page-head">
        <h1>Staj başvuruları</h1>
      </div>
      {completed ? <CompletedInternships switcher={switcher} /> : <ApplicationList switcher={switcher} />}
    </div>
  )
}

function ApplicationList({ switcher }: { switcher: ReactNode }) {
  const [apps, setApps] = useState<Application[]>([])
  const [filter, setFilter] = useState<Status | ''>('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number[]>([])
  const [message, setMessage] = useState('')

  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [saving, setSaving] = useState(false)
  const [version, reload] = useState(0)
  const refresh = useCallback(() => { setLoading(true); reload((n) => n + 1) }, [])

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const p = new URLSearchParams()
        if (filter) p.set('status', filter)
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
  }, [filter, q, version])

  const changeFilter = () => { setPage(1); setLoading(true); setSelected([]); setMessage('') }
  const result = (a: Application) => {
    const checks = a.checks ?? []
    const warnings = checks.filter((c) => c.result === 'uyari').length
    const pending = checks.some((c) => c.result === 'bilinmiyor') || !checks.some((c) => c.source === 'yz')
    if (warnings > 0) return <span className="warn">{warnings} uyarı{pending ? ' · Eksik kontrol' : ''}</span>
    if (!checks.length) return <span className="muted">Kontrol yok</span>
    if (pending) return <span className="warn">Kontrol tamamlanmadı</span>
    return <span className="ok">Uyarı yok</span>
  }
  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  async function transfer() {
    const visibleIds = selected.filter((id) => apps.some((app) => app.id === id))
    if (saving || loading || !visibleIds.length) return
    setMessage('')
    setSaving(true)
    try {
      const done = await api<Application[]>('/api/review/transfer', {
        method: 'POST',
        body: JSON.stringify({ application_ids: visibleIds }),
      })
      setMessage(`${done.length} staj aktarıldı.`)
      setSelected([])
      refresh()
    } catch (e) {
      setMessage((e as Error).message)
    } finally { setSaving(false) }
  }

  async function exportTransfers() {
    setMessage('')
    try {
      await download('/api/review/transfers/excel', 'aktarilan_stajlar.xlsx')
    } catch {
      setMessage('Excel indirilemedi. Tekrar deneyebilirsin.')
    }
  }

  const pageCount = Math.max(1, Math.ceil(apps.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const offset = (currentPage - 1) * PAGE_SIZE
  const pageRows = apps.slice(offset, offset + PAGE_SIZE)
  const firstPage = Math.max(1, Math.min(currentPage - 2, pageCount - PAGE_WINDOW + 1))
  const pageNumbers = Array.from({ length: Math.min(PAGE_WINDOW, pageCount) }, (_, i) => firstPage + i)
  useEffect(() => {
    if (!loading) setPage((previous) => Math.min(previous, pageCount))
  }, [pageCount, loading])

  const selectable = filter === 'staj_onaylandi'
  const allSelected = !!apps.length && selected.length === apps.length
  // Onaylanan ve aktarılan stajlar, Tamamlananlar listesiyle aynı sütunları gösterir.
  const finished = selectable || filter === 'aktarildi'
  const columns = finished
    ? ['Öğrenci', 'İşletme', 'Staj tarihleri', 'Gün', 'Sicil teslimi', 'Durum']
    : ['Öğrenci', 'Firma', 'Tarihler', 'Gün', 'Ön kontrol', 'Durum', 'Oluşturulma']

  return (
    <div className="application-list">
      <div className="list-tools commission-toolbar">
        <div className="commission-switcher">{switcher}</div>
        <div className="report-filters">
          <select className="commission-status-filter" aria-label="Başvuru durumu" value={filter} disabled={saving} onChange={(e) => { setFilter(e.target.value as Status | ''); changeFilter() }}>
            {FILTERS.map((f) => <option key={f} value={f}>{f ? STATUS_LABELS[f] : 'Tümü'}</option>)}
          </select>
          <input type="search" aria-label="Başvurularda ara" placeholder="Başvuru ara" value={q} disabled={saving} onChange={(e) => { setQ(e.target.value); changeFilter() }} />
        </div>
        {selectable && (
          <div className="list-actions">
            <button type="button" className="secondary" disabled={loading || saving || !apps.length}
              onClick={() => setSelected(allSelected ? [] : apps.map((a) => a.id))}>{allSelected ? 'Seçimi kaldır' : 'Tümünü seç'}</button>
            <button type="button" disabled={!selected.length || loading || saving} onClick={transfer}>Aktar ({selected.length})</button>
          </div>
        )}
        {filter === 'aktarildi' && (
          <button type="button" disabled={loading || !apps.length} onClick={exportTransfers}>Excel’i indir</button>
        )}
      </div>

      {filter === 'onaylandi' && (
        <p className="info">Onaylı başvuruları tek bir Excel ile göndermek için <Link to="/staj-burosu">Staj Bürosu</Link> sayfasını aç.</p>
      )}
      {message && <p className="info">{message}</p>}

      <div className="report-list" tabIndex={0} role="region" aria-label="Başvuru listesi">
        <table className="list">
          <thead>
            <tr>
              {selectable && <th className="select-col" />}
              {columns.map((c) => <th key={c}>{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {!loading && pageRows.map((a) => (
              <tr key={a.id}>
                {selectable && (
                  <td className="select-col"><input type="checkbox" aria-label={a.full_name + " seç"} disabled={saving} checked={selected.includes(a.id)} onChange={() => toggle(a.id)} /></td>
                )}
                <td><Link to={`/basvuru/${a.id}`}>{a.full_name}</Link><div className="muted small">{a.student_no}</div></td>
                <td>{a.company_name}{a.paid && <span className="tag">ücretli</span>}</td>
                <td>{fmtDate(a.start_date)} – {fmtDate(a.end_date)}</td>
                <td>{a.work_days}</td>
                <td>{finished ? (a.sicil_received_at ? fmtDate(a.sicil_received_at) : '—') : result(a)}</td>
                <td><StatusBadge status={a.status} /></td>
                {!finished && <td className="small muted">{fmtDateTime(a.created_at)}</td>}
              </tr>
            ))}
            {(loading || !apps.length) && <tr><td colSpan={columns.length + (selectable ? 1 : 0)} className="muted list-empty">
              {loading ? 'Başvurular yükleniyor…' : listError ? <>{listError} <button type="button" className="link small" onClick={refresh}>Tekrar dene</button></>
                : q.trim() ? 'Aramana uygun başvuru yok.' : 'Bu durumda başvuru yok.'}
            </td></tr>}
          </tbody>
        </table>
      </div>
      {!loading && pageCount > 1 && (
        <nav className="commission-pagination" aria-label="Başvuru listesi sayfaları">
          <button type="button" className="secondary" aria-label="Önceki sayfa" disabled={currentPage === 1 || saving} onClick={() => setPage(currentPage - 1)}>
            <svg aria-hidden="true" viewBox="0 0 16 16"><path d="m10 3-5 5 5 5" /></svg>
          </button>
          {pageNumbers.map((number) => (
            <button type="button" key={number} className={number === currentPage ? 'active' : 'secondary'} aria-label={`Sayfa ${number}`} aria-current={number === currentPage ? 'page' : undefined} disabled={saving} onClick={() => setPage(number)}>
              {number}
            </button>
          ))}
          <button type="button" className="secondary" aria-label="Sonraki sayfa" disabled={currentPage === pageCount || saving} onClick={() => setPage(currentPage + 1)}>
            <svg aria-hidden="true" viewBox="0 0 16 16"><path d="m6 3 5 5-5 5" /></svg>
          </button>
        </nav>
      )}
    </div>
  )
}
