import { ViewSwitch } from '../components/ViewSwitch'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, download, fmtDate, fmtDateTime, type Application, type Dispatch, type DispatchMail } from '../api'

type DispatchConfig = { recipient: string; mode: 'smtp' | 'outbox' }

export default function InternshipBureau() {
  const [rows, setRows] = useState<Application[]>([])
  const [history, setHistory] = useState<Dispatch[]>([])
  const [config, setConfig] = useState<DispatchConfig | null>(null)
  const [recipient, setRecipient] = useState("")
  const [selected, setSelected] = useState<number[]>([])
  const [showHistory, setShowHistory] = useState(false)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    const [pending, sent] = await Promise.all([
      api<Application[]>('/api/review/dispatch/pending'),
      api<Dispatch[]>('/api/review/dispatches'),
    ])
    setRows(pending)
    setHistory(sent)
    setSelected((ids) => ids.filter((id) => pending.some((a) => a.id === id)))
  }, [])

  useEffect(() => {
    Promise.all([refresh(), api<DispatchConfig>('/api/review/dispatch/config').then((data) => {
      setConfig(data)
      setRecipient(data.recipient)
    })]).catch(() => setError('Staj bürosu ekranı yüklenemedi. Sayfayı yenileyip tekrar dene.'))
      .finally(() => setLoading(false))
  }, [refresh])

  function toggle(id: number) {
    setSelected((list) => list.includes(id) ? list.filter((item) => item !== id) : [...list, id])
  }

  async function send() {
    if (!selected.length || sending) return
    setSending(true)
    setError('')
    setNotice('')
    try {
      const result = await api<Dispatch>('/api/review/dispatch', {
        method: 'POST',
        body: JSON.stringify({ application_ids: selected, recipient }),
      })
      setSelected([])
      setRows((old) => old.filter((app) => !result.application_ids.includes(app.id)))
      setHistory((old) => [result, ...old.filter((dispatch) => dispatch.id !== result.id)])
      setNotice(config?.mode === 'smtp'
        ? `${result.application_ids.length} öğrenci, tek EK-3 Excel’iyle ${result.recipient} adresine gönderildi.`
        : `${result.application_ids.length} öğrenci için EK-3 test kutusuna kaydedildi. Gerçek e-posta gönderilmedi.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gönderim tamamlanmadı.')
      await refresh().catch(() => undefined)
    } finally {
      setSending(false)
    }
  }

  async function exportExcel(dispatch: Dispatch) {
    try {
      await download(`/api/review/dispatches/${dispatch.id}/excel`, `EK-3_gonderim_${dispatch.id}.xlsx`)
    } catch {
      setError('Excel indirilemedi. Tekrar deneyebilirsin.')
    }
  }

  return (
    <section className="bureau">
      <div className="page-head">
        <h1>Staj Bürosu</h1>
        <ViewSwitch label="Staj bürosu görünümü" options={[{ label: 'Gönderilecekler', active: !showHistory, onSelect: () => setShowHistory(false) }, { label: 'Gönderim geçmişi', active: showHistory, onSelect: () => setShowHistory(true) }]} />
      </div>
      {notice && <p className="info" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {loading && <p role="status">Yükleniyor…</p>}
      {!showHistory && !loading && !rows.length && <div className="card"><strong>Gönderim bekleyen onaylı başvuru yok.</strong></div>}

      {!showHistory && !!rows.length && (
        <div className="card bureau-panel">
          <div className="row-between">
            <h2>Gönderilecek öğrenciler</h2>
            <div className="bureau-actions">
              {selected.length > 0 && <span className="muted small">{selected.length} öğrenci seçildi</span>}
              <button type="button" className="secondary" disabled={sending || loading}
                onClick={() => setSelected(selected.length === rows.length ? [] : rows.map((row) => row.id))}>
                {selected.length === rows.length ? 'Seçimi temizle' : 'Tümünü seç'}
              </button>
              {selected.length > 0 && (
                <button type="button" disabled={sending || !config || !recipient} title={recipient} onClick={send}>
                  {sending ? 'Gönderiliyor…' : 'Gönder'}
                </button>
              )}
            </div>
          </div>
          <ul className="bureau-students" aria-label="Onaylanmış öğrenciler">
            {rows.map((row) => (
              <li key={row.id}>
                <input type="checkbox" aria-label={`${row.full_name} seç`} checked={selected.includes(row.id)}
                  disabled={sending || loading} onChange={() => toggle(row.id)} />
                <div><Link to={`/basvuru/${row.id}`}>{row.full_name}</Link><div className="muted small">{row.student_no} · {row.company_name}</div></div>
                <div className="muted small">{fmtDate(row.start_date)} – {fmtDate(row.end_date)}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {showHistory && (
        <div className="bureau-history">
          {!history.length && !loading && <div className="card"><strong>Henüz kayıt yok.</strong></div>}
          {!!history.length && (
            <ul className="bureau-students card">
              {history.map((d) => <HistoryRow key={d.id} dispatch={d} onExcel={() => exportExcel(d)} />)}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

/** Bir gönderim: tıklanınca büroya giden e-postayı gösterir. */
function HistoryRow({ dispatch, onExcel }: { dispatch: Dispatch; onExcel: () => void }) {
  const [open, setOpen] = useState(false)
  const [mail, setMail] = useState<DispatchMail | null>(null)
  const [error, setError] = useState('')

  async function toggle() {
    setOpen(!open)
    if (open || mail) return
    setError('')
    try {
      setMail(await api<DispatchMail>(`/api/review/dispatches/${dispatch.id}/mail`))
    } catch {
      setError('E-posta yüklenemedi.')
    }
  }

  return (
    <li>
      <button type="button" className="mail-toggle" aria-expanded={open} onClick={toggle}>
        <span><strong>{dispatch.application_ids.length} öğrenci</strong><span className="muted small">{dispatch.recipient} · {fmtDateTime(dispatch.created_at)}</span></span>
        <span className="chevron" aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && error && <p className="error" role="alert">{error}</p>}
      {open && !error && !mail && <p role="status">Yükleniyor…</p>}
      {open && mail && (
        <div className="mail-view">
          <dl className="summary">
            <dt>Alıcı</dt><dd>{mail.recipient}</dd>
            {mail.subject && <><dt>Konu</dt><dd>{mail.subject}</dd></>}
            <dt>Tarih</dt><dd>{fmtDateTime(mail.created_at)}</dd>
            {!mail.body && <><dt>Öğrenciler</dt><dd>{mail.students.join(', ')}</dd></>}
          </dl>
          {mail.body && <p className="mail-body">{mail.body}</p>}
          <button type="button" className="secondary" onClick={onExcel}>EK-3’ü indir</button>
        </div>
      )}
    </li>
  )
}
