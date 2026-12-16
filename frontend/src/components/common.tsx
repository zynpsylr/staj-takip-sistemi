import { useEffect, useState, type ReactNode } from 'react'
import { STATUS_LABELS, download, getToken, fmtDate, fmtDateTime, type Application, type Check, type Doc, type Status } from '../api'

const STEPS: Status[] = ['hoca_incelemesinde', 'onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi']

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABELS[status]}</span>
}

/** Öğrencinin başvurusunun hangi aşamada olduğunu gösteren adım çubuğu. */
export function Stepper({ status }: { status: Status }) {
  if (status === 'taslak') return <p className="small muted">Taslak: başvuru henüz gönderilmedi.</p>
  const idx = status === 'duzeltme_istendi' ? 0 : STEPS.indexOf(status)
  return (
    <ol className="stepper">
      {STEPS.map((s, i) => (
        <li key={s} className={i < idx || (i === idx && i === STEPS.length - 1) ? 'done' : i === idx ? 'current' : ''}>
          {i === 0 && status === 'duzeltme_istendi' ? 'Düzeltme istendi' : STATUS_LABELS[s]}
        </li>
      ))}
    </ol>
  )
}

/**
 * Ön kontrolün hocaya gösterilen kısa özeti: uzun tablo yerine tek uyarı.
 * Kontroller yalnızca uyarıdır; başvuruyu reddetmez ya da geri göndermez.
 */
export function AiNotice({ checks }: { checks: Check[] }) {
  const warnings = checks.filter((c) => c.result === 'uyari')
  if (!warnings.length)
    return <div className="ai-notice ai-ok">Yapay zekâ başvuruyu inceledi, herhangi bir sorun bulmadı.</div>
  return (
    <div className="ai-notice ai-warn">
      <strong>Yapay zekâ başvuruyu inceledi: {warnings.length} konuda eksik olabilir, kontrol etmen gerekiyor.</strong>
      <ul>
        {warnings.map((c) => (
          <li key={c.no}>{c.message || c.title}</li>
        ))}
      </ul>
    </div>
  )
}

const DOC_LABELS: Record<Doc['kind'], string> = {
  ek1: 'İmzalı EK-1 / EK-1A',
  ek2: 'İmzalı EK-2',
  imzali_kabul: 'Komisyonun imzaladığı belge',
  defter: 'Staj defteri',
  sicil: 'Staj sicil fişi',
  transkript: 'Transkript',
}

/** Belgeleri indirmeden sayfanın içinde gösterir. `extra` ile sistemde üretilen belgeler (ör. EK-1) eklenir. */
export function DocumentViewer({ docs, extra = [] }: { docs: Doc[]; extra?: { key: string; label: string; render: () => ReactNode }[] }) {
  const active = docs.filter((d) => d.active)
  const [sel, setSel] = useState<string | null>(null)
  const [url, setUrl] = useState<{ src: string; type: string } | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    setUrl(null)
    setErr('')
    const doc = active.find((d) => `doc-${d.id}` === sel)
    if (!doc) return
    let src = ''
    fetch(`/api/documents/${doc.id}`, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => {
        src = URL.createObjectURL(b)
        setUrl({ src, type: b.type })
      })
      .catch(() => setErr('Belge açılamadı'))
    return () => {
      if (src) URL.revokeObjectURL(src)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel])

  if (!active.length && !extra.length) return <p className="muted">Belge yok.</p>
  const current = active.find((d) => `doc-${d.id}` === sel)
  const ex = extra.find((e) => e.key === sel)
  return (
    <div>
      <div className="doc-tabs">
        {extra.map((e) => (
          <button key={e.key} className={sel === e.key ? 'on' : ''} onClick={() => setSel(sel === e.key ? null : e.key)}>
            {e.label}
          </button>
        ))}
        {active.map((d) => (
          <button key={d.id} className={sel === `doc-${d.id}` ? 'on' : ''}
            onClick={() => setSel(sel === `doc-${d.id}` ? null : `doc-${d.id}`)}>
            {DOC_LABELS[d.kind]}
          </button>
        ))}
      </div>
      {ex && <div className="doc-frame doc-frame-html">{ex.render()}</div>}
      {current && (
        <div className="doc-frame">
          <div className="row-between small muted doc-meta">
            <span>{current.original_name}, {fmtDateTime(current.uploaded_at)}</span>
            <button className="link" onClick={() => download(`/api/documents/${current.id}`, current.original_name)}>İndir</button>
          </div>
          {err && <p className="error">{err}</p>}
          {url && (url.type.startsWith('image/')
            ? <img src={url.src} alt={current.original_name} />
            : <iframe src={url.src} title={current.original_name} />)}
        </div>
      )}
    </div>
  )
}

export function History({ app }: { app: Application }) {
  return (
    <ul className="history">
      {app.events.map((e, i) => (
        <li key={i}>
          <span className="muted small">{fmtDateTime(e.created_at)}</span> {STATUS_LABELS[e.to_status]}
          {e.note && <div className="note">{e.note}</div>}
        </li>
      ))}
    </ul>
  )
}

export function Summary({ app }: { app: Application }) {
  return (
    <dl className="summary">
      <dt>Öğrenci</dt><dd>{app.full_name} ({app.student_no})</dd>
      <dt>T.C.</dt><dd>{app.tc_no}</dd>
      <dt>Telefon / e-posta</dt><dd>{app.phone} · {app.email}</dd>
      <dt>Staj</dt>
      <dd>
        {app.internship_no}. staj, {app.kind === 'yaz' ? 'yaz dönemi' : 'dönem içi'}, {app.paid ? 'ücretli' : 'ücretsiz'}
      </dd>
      <dt>Tarihler</dt>
      <dd>
        {fmtDate(app.start_date)} – {fmtDate(app.end_date)} ({app.work_days} iş günü
        {app.saturday_included ? ', cumartesi dahil' : ''})
      </dd>
      <dt>İşletme</dt><dd>{app.company_name}, {app.company_address}</dd>
      <dt>Faaliyet alanı</dt><dd>{app.company_field || '—'}</dd>
      <dt>Sorumlu mühendis</dt><dd>{app.supervisor_name || '—'} {app.supervisor_title && `(${app.supervisor_title})`}</dd>
      <dt>İşletme telefonu</dt><dd>{app.company_contact_phone}</dd>
      {app.paid && (
        <>
          <dt>Vergi / banka</dt>
          <dd>{app.tax_no} · {app.tax_office} · {app.bank_name} · {app.iban}</dd>
        </>
      )}
    </dl>
  )
}
