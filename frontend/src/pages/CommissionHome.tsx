import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, fmtDate, type Application, type Status } from '../api'
import { CommissionBadge } from '../components/common'
import { pendingRequest, REQUEST_NAMES } from '../components/StudentRequests'
import { ViewSwitch } from '../components/ViewSwitch'
import { isAwaiting, reviewQueue, waitingSince, warningCount } from '../reviewQueue'
import CompletedInternships from './CompletedInternships'
import './CommissionHome.css'

/** Biten stajlar burada değil, Tamamlananlar sekmesinde görünür. */
const DONE: Status[] = ['staj_onaylandi', 'aktarildi']
const PAGE_SIZE = 20

/** Hocanın ana sayfası: inceleme bekleyenler, süreçtekiler ve tamamlanan stajlar ayrı sekmelerde. */
export default function CommissionHome() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('sekme')
  const [apps, setApps] = useState<Application[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState(params.get('q') ?? '')

  const load = useCallback(() => {
    setFailed(false)
    api<Application[]>('/api/review/applications').then(setApps).catch(() => setFailed(true))
  }, [])
  useEffect(load, [load])

  const found = apps?.filter((a) => !DONE.includes(a.status) && matches(a, q))
  const awaiting = found && reviewQueue(found)
  // İptal edilenler süreçtekilerin sonunda durur
  const canceled = (a: Application) => Number(a.status === 'iptal_edildi')
  const inProgress = found?.filter((a) => !isAwaiting(a)).sort((a, b) => canceled(a) - canceled(b))

  const switcher = (
    <ViewSwitch label="Başvuru görünümü" options={[
      { label: 'İncelemeni bekleyenler', count: awaiting?.length, active: tab !== 'surecte' && tab !== 'tamamlananlar', onSelect: () => setParams({}) },
      { label: 'Süreçte', count: inProgress?.length, active: tab === 'surecte', onSelect: () => setParams({ sekme: 'surecte' }) },
      { label: 'Tamamlananlar', active: tab === 'tamamlananlar', onSelect: () => { setQ(''); setParams({ sekme: 'tamamlananlar' }) } },
    ]} />
  )

  return (
    <div className="commission-home">
      <div className="page-head"><h1>Staj başvuruları</h1></div>
      {tab === 'tamamlananlar' ? <CompletedInternships switcher={switcher} /> : (
        <>
          <div className="commission-toolbar">
            <div className="commission-switcher">{switcher}</div>
            <label className="search-box">
              <svg aria-hidden="true" viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>
              <input type="search" aria-label="Başvurularda ara" placeholder="Öğrenci, numara veya firma ara" value={q}
                onChange={(e) => {
                  setQ(e.target.value)
                  if (params.has('sayfa')) setParams((p) => { p.delete('sayfa'); return p }, { replace: true })
                }} />
            </label>
          </div>
          {failed && <p className="error">Başvurular yüklenemedi. <button type="button" className="link small" onClick={load}>Tekrar dene</button></p>}
          {!apps && !failed && <p className="muted" role="status">Başvurular yükleniyor…</p>}
          {awaiting && inProgress && (tab === 'surecte'
            ? <ApplicationTable key="surecte" apps={inProgress} q={q} other={{ label: 'İncelemeni bekleyenler', count: awaiting.length, onSelect: () => setParams({}) }} />
            : <ApplicationTable key="bekleyen" waiting apps={awaiting} q={q} other={{ label: 'Süreçte', count: inProgress.length, onSelect: () => setParams({ sekme: 'surecte' }) }} />)}
        </>
      )}
    </div>
  )
}

const lower = (s: string) => s.toLocaleLowerCase('tr')
const matches = (a: Application, q: string) =>
  [a.full_name, a.student_no, a.company_name].some((field) => lower(field ?? '').includes(lower(q.trim())))

function waitingLabel(a: Application) {
  const days = Math.floor((Date.now() - waitingSince(a)) / 86_400_000)
  return days < 1 ? 'Bugün' : `${days} gün`
}

/** Hocanın incelemeden önce bilmesi gerekenler: geri gelen başvuru, ön kontrol uyarısı, yüklenen defter. */
function Flags({ app: a }: { app: Application }) {
  const last = a.events.at(-1)
  const resubmitted = a.status === 'hoca_incelemesinde' && last?.from_status === 'duzeltme_istendi'
  const note = last?.note?.startsWith('Öğrenci notu: ') ? last.note.slice(14) : null
  const warnings = warningCount(a)
  const request = pendingRequest(a)
  const unfinished = a.status === 'hoca_incelemesinde' && !warnings && a.checks?.some((c) => c.result === 'bilinmiyor')
  return (
    <div className="pill-row">
      {request && <span className="pill pill-info">{REQUEST_NAMES[request.kind]}</span>}
      {a.status === 'defter_incelemede' && <span className="pill pill-info">Defter yüklendi</span>}
      {warnings > 0 && <span className="pill pill-warn" title={`Ön kontrolde ${warnings} uyarı`}>⚠ {warnings} uyarı</span>}
      {unfinished && <span className="pill pill-warn">⚠ Ön kontrol tamamlanmadı</span>}
      {resubmitted && (
        <span className="pill pill-back" title={note ?? undefined}>
          <i className="dot-yellow" aria-hidden="true" />Düzeltilip geldi{note && ' · not var'}
        </span>
      )}
    </div>
  )
}

interface OtherTab { label: string; count: number; onSelect: () => void }

function ApplicationTable({ apps, q, waiting = false, other }: { apps: Application[]; q: string; waiting?: boolean; other: OtherTab }) {
  const [params, setParams] = useSearchParams()
  const warned = apps.filter(warningCount)
  const onlyWarned = waiting && params.has('uyari')
  const rows = onlyWarned ? warned : apps
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(params.get('sayfa'))) || 1))
  const start = (page - 1) * PAGE_SIZE

  // Başvurudan geri dönünce aynı sekme, sayfa, filtre ve arama açılsın
  const back = new URLSearchParams(params)
  if (q.trim()) back.set('q', q.trim())
  else back.delete('q')
  const state = { from: '/?' + back }

  function goTo(n: number) {
    setParams((p) => { p.set('sayfa', String(n)); return p })
    window.scrollTo({ top: 0 })
  }

  let empty: ReactNode = null
  if (!rows.length) {
    if (onlyWarned) empty = 'Ön kontrolde uyarı olan başvuru yok.'
    else if (!q.trim()) empty = waiting ? 'İncelemeni bekleyen başvuru yok.' : 'Süreçte başvuru yok.'
    else empty = <>Aramana uygun başvuru bu sekmede yok.{other.count > 0 && <> <button type="button" className="link" onClick={other.onSelect}>{other.label} sekmesinde {other.count} sonuç var</button></>}</>
  }

  return (
    <section className="application-list">
      {waiting && (warned.length > 0 || onlyWarned) && (
        <label className="inline warn-filter">
          <input type="checkbox" checked={onlyWarned} onChange={(e) => setParams(e.target.checked ? { uyari: '1' } : {})} />
          Yalnızca ön kontrolde uyarı olanlar ({warned.length})
        </label>
      )}
      {empty ? <p className="muted">{empty}</p> : (
        <table className="app-table">
          <thead><tr>
            <th scope="col">Öğrenci</th><th scope="col">İşletme</th><th scope="col">Staj tarihleri</th>
            <th scope="col">Durum</th><th scope="col">{waiting ? 'Bekliyor' : 'Başvuru'}</th>
          </tr></thead>
          <tbody>{rows.slice(start, start + PAGE_SIZE).map((a) => (
            <tr key={a.id}>
              <td className="cell-student"><Link to={`/basvuru/${a.id}`} state={state} className="row-title">{a.full_name}</Link> <span className="muted">{a.student_no}</span></td>
              <td className="cell-company" title={a.company_name}>{a.company_name}</td>
              <td className="cell-dates">{fmtDate(a.start_date)} – {fmtDate(a.end_date)} <span className="muted">· {a.work_days} gün</span></td>
              <td className="cell-flags">{waiting ? <Flags app={a} /> : <div className="pill-row"><CommissionBadge app={a} /></div>}</td>
              <td className="cell-when muted">{waiting
                ? <span title={new Date(waitingSince(a)).toLocaleDateString('tr-TR')}>{waitingLabel(a)}</span>
                : fmtDate(a.created_at)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {pages > 1 && (
        <nav className="pager" aria-label="Sayfalar">
          <span className="muted">{rows.length} başvurudan {start + 1}–{Math.min(start + PAGE_SIZE, rows.length)} arası</span>
          <div className="row">
            <button type="button" className="secondary" disabled={page === 1} onClick={() => goTo(page - 1)}>← Önceki</button>
            <span>{page} / {pages}</span>
            <button type="button" className="secondary" disabled={page === pages} onClick={() => goTo(page + 1)}>Sonraki →</button>
          </div>
        </nav>
      )}
    </section>
  )
}
