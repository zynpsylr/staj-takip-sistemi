import { MailCompose, type Draft } from '../components/MailCompose'
import { ViewSwitch } from '../components/ViewSwitch'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, download, fmtDate, fmtDateTime, idQuery, type Application, type Dispatch, type DispatchMail, type DispatchPreview } from '../api'

export default function InternshipBureau() {
  const [rows, setRows] = useState<Application[]>([])
  const [history, setHistory] = useState<Dispatch[]>([])
  // Pencere kapatılınca yazılanlar durur; aynı öğrencilerle yeniden açılırsa geri gelir.
  const [draft, setDraft] = useState<Draft | null>(null)
  const [composing, setComposing] = useState(false)
  const [opening, setOpening] = useState(false)
  const [sendError, setSendError] = useState('')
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
    refresh().catch(() => setError('Staj bürosu ekranı yüklenemedi. Sayfayı yenileyip tekrar dene.'))
      .finally(() => setLoading(false))
  }, [refresh])

  function toggle(id: number) {
    setSelected((list) => list.includes(id) ? list.filter((item) => item !== id) : [...list, id])
  }

  async function compose() {
    if (!selected.length || opening) return
    setOpening(true)
    setError('')
    setNotice('')
    setSendError('')
    const ids = [...selected].sort((a, b) => a - b)
    try {
      const preview = await api<DispatchPreview>(`/api/review/dispatch/preview?${idQuery(ids)}`)
      const kept = draft && idQuery(draft.ids) === idQuery(ids) ? { recipient: draft.recipient, subject: draft.subject, body: draft.body } : {}
      setDraft({ ...preview, ...kept, ids, defaultRecipient: preview.recipient })
      setComposing(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'E-posta hazırlanamadı.')
      await refresh().catch(() => undefined)
    } finally {
      setOpening(false)
    }
  }

  async function send() {
    if (!draft || sending) return
    setSending(true)
    setSendError('')
    try {
      const result = await api<Dispatch>('/api/review/dispatch', {
        method: 'POST',
        body: JSON.stringify({ application_ids: draft.ids, recipient: draft.recipient.trim(), subject: draft.subject, body: draft.body }),
      })
      setComposing(false)
      setDraft(null)
      setSelected([])
      setRows((old) => old.filter((app) => !result.application_ids.includes(app.id)))
      setHistory((old) => [result, ...old.filter((dispatch) => dispatch.id !== result.id)])
      setNotice(draft.mode === 'smtp'
        ? `${result.application_ids.length} öğrenci, tek EK-3 Excel’iyle ${result.recipient} adresine gönderildi.`
        : `${result.application_ids.length} öğrenci için EK-3 test kutusuna kaydedildi. Gerçek e-posta gönderilmedi.`)
    } catch (e) {
      setSendError(e instanceof Error ? e.message : 'Gönderim tamamlanmadı.')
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

  // Pencere açıkken seçim değişmez: mesajdaki öğrenciler ekteki listeyle aynı kalır.
  const locked = loading || opening || composing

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
              <button type="button" className="secondary" disabled={locked}
                onClick={() => setSelected(selected.length === rows.length ? [] : rows.map((row) => row.id))}>
                {selected.length === rows.length ? 'Seçimi temizle' : 'Tümünü seç'}
              </button>
              {selected.length > 0 && (
                <button type="button" disabled={locked} onClick={compose}>
                  Gönder
                </button>
              )}
            </div>
          </div>
          <ul className="bureau-students" aria-label="Onaylanmış öğrenciler">
            {rows.map((row) => (
              <li key={row.id}>
                <input type="checkbox" aria-label={`${row.full_name} seç`} checked={selected.includes(row.id)}
                  disabled={locked} onChange={() => toggle(row.id)} />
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
      {composing && draft && (
        <MailCompose draft={draft} sending={sending} error={sendError} onChange={setDraft} onSend={send}
          onClose={() => setComposing(false)} />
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
