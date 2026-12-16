import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { STATUS_LABELS, api, download, fmtDate, fmtDateTime, type Application, type Dispatch, type Status } from '../api'
import { StatusBadge } from '../components/common'

const FILTERS: (Status | '')[] = ['', 'hoca_incelemesinde', 'duzeltme_istendi', 'onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi', 'defter_incelemede', 'defter_duzeltme_istendi', 'staj_onaylandi', 'aktarildi']

export default function CommissionHome() {
  const [apps, setApps] = useState<Application[]>([])
  const [filter, setFilter] = useState<Status | ''>('hoca_incelemesinde')
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<number[]>([])
  const [recipient, setRecipient] = useState('mfstaj@balikesir.edu.tr')
  const [dispatches, setDispatches] = useState<Dispatch[]>([])
  const [message, setMessage] = useState('')

  const load = useCallback(() => {
    const p = new URLSearchParams()
    if (filter) p.set('status', filter)
    if (q) p.set('q', q)
    api<Application[]>(`/api/review/applications?${p}`).then(setApps)
    api<Dispatch[]>('/api/review/dispatches').then(setDispatches)
  }, [filter, q])

  useEffect(load, [load])

  const warnings = (a: Application) => a.checks?.filter((c) => c.result === 'uyari').length ?? 0
  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  async function send() {
    setMessage('')
    try {
      const d = await api<Dispatch>('/api/review/dispatch', {
        method: 'POST',
        body: JSON.stringify({ application_ids: selected, recipient }),
      })
      setMessage(`${d.application_ids.length} öğrenci tek e-postayla ${d.recipient} adresine gönderildi.`)
      setSelected([])
      load()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  async function transfer() {
    setMessage('')
    try {
      const done = await api<Application[]>('/api/review/transfer', {
        method: 'POST',
        body: JSON.stringify({ application_ids: selected }),
      })
      setMessage(`${done.length} staj aktarıldı.`)
      setSelected([])
      load()
    } catch (e) {
      setMessage((e as Error).message)
    }
  }

  const selectable = filter === 'onaylandi' || filter === 'staj_onaylandi'

  return (
    <div>
      <div className="page-head">
        <h1>Staj başvuruları</h1>
        <div className="report-filters">
          <select aria-label="Başvuru durumu" value={filter} onChange={(e) => { setFilter(e.target.value as Status | ''); setSelected([]) }}>
            {FILTERS.map((f) => <option key={f} value={f}>{f ? STATUS_LABELS[f] : 'Tümü'}</option>)}
          </select>
          <input type="search" aria-label="Başvurularda ara" placeholder="Başvuru ara" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {filter === 'onaylandi' && (
        <div className="card dispatch">
          <strong>Staj bürosuna toplu gönderim</strong>
          <p className="muted small">
            İşaretlediğin onaylı başvurular tek EK-3 Excel dosyasıyla tek e-postada gönderilir; öğrencilere bildirim gider.
          </p>
          <div className="row">
            <input value={recipient} onChange={(e) => setRecipient(e.target.value)} type="email" />
            <button disabled={!selected.length} onClick={send}>{selected.length} öğrenciyi gönder</button>
            <button className="secondary" onClick={() => setSelected(apps.map((a) => a.id))}>Tümünü seç</button>
          </div>
        </div>
      )}
      {filter === 'staj_onaylandi' && (
        <div className="card dispatch">
          <strong>Danışmanlara aktar</strong>
          <div className="row">
            <button disabled={!selected.length} onClick={transfer}>{selected.length} stajı aktar</button>
            <button className="secondary" onClick={() => setSelected(apps.map((a) => a.id))}>Tümünü seç</button>
          </div>
        </div>
      )}
      {filter === 'aktarildi' && (
        <div className="row">
          <button className="secondary" onClick={() => download('/api/review/transfers/excel', 'aktarilan_stajlar.xlsx')}>
            Aktarılan stajlar Excel
          </button>
        </div>
      )}
      {message && <p className="info">{message}</p>}

      <div className="report-list" tabIndex={0} role="region" aria-label="Başvuru listesi">
        <table className="list">
          <thead>
            <tr>
              {selectable && <th />}
              <th>Öğrenci</th><th>Firma</th><th>Tarihler</th><th>Gün</th><th>Ön kontrol</th><th>Durum</th><th>Güncelleme</th>
            </tr>
          </thead>
          <tbody>
            {apps.map((a) => (
              <tr key={a.id}>
                {selectable && (
                  <td><input type="checkbox" checked={selected.includes(a.id)} onChange={() => toggle(a.id)} /></td>
                )}
                <td><Link to={`/basvuru/${a.id}`}>{a.full_name}</Link><div className="muted small">{a.student_no}</div></td>
                <td>{a.company_name}{a.paid && <span className="tag">ücretli</span>}</td>
                <td>{fmtDate(a.start_date)} – {fmtDate(a.end_date)}</td>
                <td>{a.work_days}</td>
                <td>{warnings(a) ? <span className="warn">{warnings(a)} uyarı</span> : <span className="ok">temiz</span>}</td>
                <td><StatusBadge status={a.status} /></td>
                <td className="small muted">{fmtDateTime(a.created_at)}</td>
              </tr>
            ))}
            {!apps.length && <tr><td colSpan={selectable ? 8 : 7} className="muted">Bu durumda başvuru yok.</td></tr>}
          </tbody>
        </table>
      </div>

      {dispatches.length > 0 && (
        <>
          <h2>Geçmiş gönderimler</h2>
          <ul>
            {dispatches.map((d) => (
              <li key={d.id}>
                {fmtDateTime(d.created_at)} · {d.application_ids.length} öğrenci · {d.recipient} ·{' '}
                <button className="link" onClick={() => download(`/api/review/dispatches/${d.id}/excel`, `EK-3_gonderim_${d.id}.xlsx`)}>
                  Excel'i indir
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
