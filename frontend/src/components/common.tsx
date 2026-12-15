import { STATUS_LABELS, download, fmtDate, fmtDateTime, type Application, type Check, type Doc, type Status } from '../api'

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

const RESULT_TEXT = { ok: 'Uygun', uyari: 'Uyarı', bilinmiyor: 'Bakılmalı' }

export function ChecksList({ checks }: { checks: Check[] }) {
  const warnings = checks.filter((c) => c.result === 'uyari').length
  const unknown = checks.filter((c) => c.result === 'bilinmiyor').length
  return (
    <div>
      <p className="muted">
        {warnings} uyarı, {unknown} madde elle bakılmalı. Kontroller yalnızca uyarıdır; karar komisyonundur.
      </p>
      <table className="checks">
        <tbody>
          {checks.map((c) => (
            <tr key={c.no} className={`check-${c.result}`}>
              <td>{c.no}</td>
              <td>
                {c.title}
                {c.message && <div className="muted small">{c.message}</div>}
              </td>
              <td className="small">{c.source === 'yz' ? 'YZ' : 'Kural'}</td>
              <td className="result">{RESULT_TEXT[c.result]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const DOC_LABELS: Record<Doc['kind'], string> = {
  ek1: 'EK-1 Staj Kabul Formu',
  ek2: 'EK-2 İşsizlik Fonu Bilgi Formu',
  imzali_kabul: 'Komisyonun imzaladığı belge',
  defter: 'Staj defteri',
  sicil: 'Staj sicil fişi',
}

export function DocumentList({ docs }: { docs: Doc[] }) {
  const active = docs.filter((d) => d.active)
  if (!active.length) return <p className="muted">Belge yok.</p>
  return (
    <ul className="docs">
      {active.map((d) => (
        <li key={d.id}>
          <button className="link" onClick={() => download(`/api/documents/${d.id}`, d.original_name)}>
            {DOC_LABELS[d.kind]}
          </button>
          <span className="muted small"> {d.original_name}, {fmtDateTime(d.uploaded_at)}</span>
        </li>
      ))}
    </ul>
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
