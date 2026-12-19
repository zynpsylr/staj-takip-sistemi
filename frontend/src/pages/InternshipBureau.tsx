import { ViewSwitch } from '../components/ViewSwitch'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, download, fmtDate, fmtDateTime, type Application, type Dispatch, type DispatchMail } from '../api'

type DispatchConfig = { recipient: string; mode: 'smtp' | 'outbox' }
type Prepared = { recipient: string; ids: number[]; names: string[] }

export default function InternshipBureau() {
  const [rows, setRows] = useState<Application[]>([])
  const [history, setHistory] = useState<Dispatch[]>([])
  const [config, setConfig] = useState<DispatchConfig | null>(null)
  const [recipient, setRecipient] = useState('')
  const [selected, setSelected] = useState<number[]>([])
  const [prepared, setPrepared] = useState<Prepared | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    const [pending, sent] = await Promise.all([
      api<Application[]>('/api/review/applications?status=onaylandi'),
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
    if (!prepared || sending) return
    setSending(true)
    setError('')
    setNotice('')
    try {
      const result = await api<Dispatch>('/api/review/dispatch', {
        method: 'POST',
        body: JSON.stringify({ application_ids: prepared.ids, recipient: prepared.recipient }),
      })
      setPrepared(null)
      setSelected([])
      setRows((old) => old.filter((app) => !result.application_ids.includes(app.id)))
      setHistory((old) => [result, ...old.filter((dispatch) => dispatch.id !== result.id)])
      setNotice(config?.mode === 'smtp'
        ? `${result.application_ids.length} öğrenci, tek EK-3 Excel’iyle ${result.recipient} adresine gönderildi.`
        : `${result.application_ids.length} öğrenci için EK-3 test kutusuna kaydedildi. Gerçek e-posta gönderilmedi.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gönderim tamamlanmadı.')
      setPrepared(null)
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
            <button type="button" className="secondary" disabled={!!prepared || loading}
              onClick={() => setSelected(selected.length === rows.length ? [] : rows.map((row) => row.id))}>
              {selected.length === rows.length ? 'Seçimi temizle' : 'Tümünü seç'}
            </button>
          </div>
          <ul className="bureau-students" aria-label="Onaylanmış öğrenciler">
            {rows.map((row) => (
              <li key={row.id}>
                <input type="checkbox" aria-label={`${row.full_name} seç`} checked={selected.includes(row.id)}
                  disabled={!!prepared || loading} onChange={() => toggle(row.id)} />
                <div><Link to={`/basvuru/${row.id}`}>{row.full_name}</Link><div className="muted small">{row.student_no} · {row.company_name}</div></div>
                <div className="muted small">{fmtDate(row.start_date)} – {fmtDate(row.end_date)}</div>
              </li>
            ))}
          </ul>
          {prepared ? (
            <div className="bureau-confirm">
              <h3>Gönderimi kontrol et</h3>
              <p><strong>Alıcı:</strong> {prepared.recipient}<br /><strong>Ek:</strong> Tek EK-3 Excel · {prepared.ids.length} öğrenci</p>
              <details><summary>Seçilen öğrenciler</summary><ul>{prepared.names.map((name, i) => <li key={prepared.ids[i]}>{name}</li>)}</ul></details>
              <div className="row">
                <button type="button" disabled={sending} onClick={send}>
                  {sending ? 'İşleniyor…' : config?.mode === 'outbox' ? 'Test gönderimini kaydet' : 'E-postayı gönder'}
                </button>
                <button type="button" className="secondary" disabled={sending} onClick={() => setPrepared(null)}>Geri</button>
              </div>
            </div>
          ) : (
            <form className="bureau-send" onSubmit={(e) => {
              e.preventDefault()
              const group = rows.filter((row) => selected.includes(row.id))
              if (group.length && config) setPrepared({ recipient: recipient.trim(), ids: group.map((row) => row.id), names: group.map((row) => row.full_name) })
            }}>
              <label>Büro e-posta adresi
                <input type="email" required value={recipient} onChange={(e) => setRecipient(e.target.value)} />
              </label>
              <button type="submit" disabled={!selected.length || !config || !recipient.trim()}>{selected.length} öğrenci için hazırla</button>
            </form>
          )}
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
