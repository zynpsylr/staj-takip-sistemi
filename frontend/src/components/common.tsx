import { useEffect, useState } from 'react'
import { STATUS_LABELS, download, getToken, fmtDateTime, type Application, type Check, type Doc, type Status } from '../api'

/** Büroya gönderim komisyonun iç adımıdır; öğrenci onaydan sonra yalnızca "Onaylandı" görür. */
const forStudent = (status: Status): Status => (status === 'buroya_gonderildi' ? 'onaylandi' : status)

export function StatusBadge({ status: real, student = false }: { status: Status; student?: boolean }) {
  const status = student ? forStudent(real) : real
  return <span className={`badge badge-${status}`}>{STATUS_LABELS[status]}</span>
}

interface Phase { title: string; statuses: Status[]; hint: Partial<Record<Status, string>> }

/** Staj süreci: başvurudan stajın onaylanmasına kadar altı aşama (komisyonun gördüğü). */
const PHASES: Phase[] = [
  { title: 'Başvuru formları', statuses: ['taslak', 'duzeltme_istendi'],
    hint: { taslak: 'Formları doldur, imzalat, yükle ve gönder.', duzeltme_istendi: 'Hoca düzeltme istedi: notu oku, düzeltip yeniden gönder.' } },
  { title: 'Hoca onayı', statuses: ['hoca_incelemesinde'], hint: { hoca_incelemesinde: 'Başvurun hocanın incelemesinde. Sonuç e-postayla da gelir.' } },
  { title: 'Staj bürosu ve SGK', statuses: ['onaylandi'], hint: {} },
  { title: 'Staj', statuses: ['buroya_gonderildi', 'imzali_belge_yuklendi'], hint: {} },
  { title: 'Defter ve sicil fişi', statuses: ['defter_bekleniyor', 'defter_incelemede', 'defter_duzeltme_istendi'],
    hint: { defter_bekleniyor: 'Staj defterini yükleyip gönder; sicil fişini kapalı zarfla elden teslim et.', defter_incelemede: 'Defterin hocanın incelemesinde.', defter_duzeltme_istendi: 'Hoca defterde düzeltme istedi: notu oku, yeniden yükle.' } },
  { title: 'Tamamlandı', statuses: ['staj_onaylandi', 'aktarildi'],
    hint: { staj_onaylandi: 'Stajın onaylandı.', aktarildi: 'Süreç tamamlandı; danışmanının OBS not girişi bekleniyor.' } },
]

const SGK_HINT = "Staja başlamadan önce e-Devlet'ten SGK girişini kontrol et."
/** Öğrencide büro aşaması yoktur: hoca onayından sonra doğrudan "Staj" aşaması gelir. */
const STUDENT_PHASES: Phase[] = PHASES.filter((p) => p.title !== 'Staj bürosu ve SGK').map((p) => (p.title === 'Staj'
  ? { ...p, statuses: ['onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi'],
      hint: { onaylandi: SGK_HINT, buroya_gonderildi: SGK_HINT, imzali_belge_yuklendi: SGK_HINT } }
  : p))

const phaseOf = (phases: Phase[], status: Status) => phases.findIndex((p) => p.statuses.includes(status))
/** Öğrencinin ana sayfasındaki sıradaki adım. */
export const nextStep = (status: Status) => STUDENT_PHASES[phaseOf(STUDENT_PHASES, status)]?.hint[status] ?? ''
/** Öğrencinin gördüğü aşama adı (ör. "Staj"). */
export const studentPhase = (status: Status) => STUDENT_PHASES[phaseOf(STUDENT_PHASES, status)]?.title ?? ''
const WARN: Status[] = ['duzeltme_istendi', 'defter_duzeltme_istendi']

/** Başvurunun süreçteki yeri: tamamlanan aşamalar yeşil tikli, şu anki aşama vurgulu. */
export function Stepper({ status, compact = false, student = false }: { status: Status; compact?: boolean; student?: boolean }) {
  const phases = student ? STUDENT_PHASES : PHASES
  const idx = phaseOf(phases, status)
  const done = (i: number) => i < idx || (i === idx && i === phases.length - 1)
  return (
    <div className={`journey ${compact ? 'compact' : ''}`}>
      <ol>
        {phases.map((p, i) => (
          <li key={p.title} className={done(i) ? 'done' : i === idx ? (WARN.includes(status) ? 'current warn' : 'current') : ''}>
            <span className="dot">{done(i) ? '✓' : WARN.includes(status) && i === idx ? '!' : i + 1}</span>
            <span className="t">{p.title}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/**
 * Ön kontrolün hocaya gösterilen kısa özeti: uzun tablo yerine tek uyarı.
 * Kontroller yalnızca uyarıdır; başvuruyu reddetmez ya da geri göndermez.
 */
export function AiNotice({ checks }: { checks: Check[] }) {
  const visual = checks.filter((c) => c.source === 'yz')
  const warnings = checks.filter((c) => c.result === 'uyari')
  const unknown = visual.filter((c) => c.result === 'bilinmiyor')
  const completed = visual.length > 0 && unknown.length === 0
  if (!warnings.length && completed)
    return <div className="ai-notice ai-ok">Ön kontrolde uyarı yok. Nihai değerlendirme komisyonda.</div>
  return (
    <div className="ai-notice ai-warn">
      <strong>{warnings.length ? `${warnings.length} madde incelenmeli.` : 'Belgeyi komisyon incelemeli.'}</strong>
      {!visual.length || (unknown.length > 0 && unknown.length === visual.length)
        ? <p>Belge ön kontrolü tamamlanmadı.{unknown[0]?.message ? ` ${unknown[0].message}` : ''}</p>
        : unknown.length > 0 && (
          <p>{unknown.length} görsel kontrol doğrulanamadı: {unknown.map((c) => c.title).join('; ')}.</p>
        )}
      {warnings.length > 0 && (
        <ul>
          {warnings.map((c) => (
            <li key={c.no}>{c.title}{c.message ? `: ${c.message}` : ''}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

const DOC_LABELS: Record<Doc['kind'], string> = {
  ek1: 'EK-1 (imzalı)',
  ek2: 'EK-2 (imzalı)',
  imzali_kabul: 'Komisyonun imzaladığı belge',
  defter: 'Staj defteri',
  sicil: 'Staj sicil fişi',
  transkript: 'Transkript',
}

/** Kayıtların adı: "Öğrenci adı - Şirket adı". */
export const appTitle = (a: Pick<Application, 'full_name' | 'company_name'>, fallback = 'Staj başvurusu') =>
  [a.full_name, a.company_name].filter(Boolean).join(' - ') || fallback

export const docLabel = (doc: Doc['kind'], kind: Application['kind']) =>
  doc === 'ek1' && kind === 'donem_ici' ? 'EK-1A (imzalı)' : DOC_LABELS[doc]

/** Belgeleri indirmeden sayfanın içinde gösterir. Yalnızca yüklenmiş belgeler görünür. */
export function DocumentViewer({ docs, kind, appId, studentNo }: { docs: Doc[]; kind: Application['kind']; appId?: number; studentNo?: string }) {
  // Komisyonun imzaladığı belge, EK-1'in güncel hâlidir: ikisi ayrı ayrı gösterilmez.
  const signed = docs.some((d) => d.active && d.kind === 'imzali_kabul')
  const active = docs.filter((d) => d.active && !(signed && d.kind === 'ek1'))
  const label = (d: Doc) => docLabel(d.kind === 'imzali_kabul' ? 'ek1' : d.kind, kind)
  const [sel, setSel] = useState<string | null>(null)
  const [url, setUrl] = useState<{ src: string; type: string } | null>(null)
  const [downloadError, setDownloadError] = useState('')
  const [err, setErr] = useState('')
  const [ek3, setEk3] = useState<{ label: string; value: string }[] | null>(null)
  useEffect(() => {
    if (sel !== 'ek3' || !appId) return
    setEk3(null)
    fetch(`/api/applications/${appId}/ek3`, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setEk3)
      .catch(() => setDownloadError('EK-3 açılamadı.'))
  }, [sel, appId])

  useEffect(() => {
    setUrl(null)
    setErr('')
    const doc = active.find((d) => `doc-${d.id}` === sel)
    if (!doc) return
    let src = ''
    const controller = new AbortController()
    fetch(`/api/documents/${doc.id}`, { signal: controller.signal, headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => {
        if (controller.signal.aborted) return
        src = URL.createObjectURL(b)
        setUrl({ src, type: b.type })
      })
      .catch(() => { if (!controller.signal.aborted) setErr('Belge açılamadı') })
    return () => {
      controller.abort()
      if (src) URL.revokeObjectURL(src)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel])

  if (!active.length && !appId) return <p className="muted">Belge yok.</p>
  const current = active.find((d) => `doc-${d.id}` === sel)
  return (
    <div>
      <div className="doc-tabs">
        {active.map((d) => (
          <button key={d.id} className={sel === `doc-${d.id}` ? 'on' : ''}
            onClick={() => setSel(sel === `doc-${d.id}` ? null : `doc-${d.id}`)}>
            {label(d)}
          </button>
        ))}
        {/* EK-3: öğrencinin başvuruda doldurduğu bilgiler, Excel şablonundaki sütunlarla */}
        {appId && (
          <button type="button" className={sel === 'ek3' ? 'on' : ''} onClick={() => setSel(sel === 'ek3' ? null : 'ek3')}>
            EK-3
          </button>
        )}
        {/* PDF görüntüleyicide indirme var; resimde yok */}
        {current && url?.type.startsWith('image/') && (
          <button type="button" aria-label="İndir" title="İndir"
            onClick={() => void download(`/api/documents/${current.id}`, current.original_name).catch(() => setDownloadError('Belge indirilemedi.'))}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" /></svg>
          </button>
        )}
      </div>
      {downloadError && <p className="error small" role="alert">{downloadError}</p>}
      {sel === 'ek3' && appId && (
        <div className="ek3-view">
          <div className="ek3-head">
            <button type="button" className="secondary"
              onClick={() => void download(`/api/applications/${appId}/forms/ek3?download=true`, `EK-3_${studentNo || 'staj'}.xlsx`).catch(() => setDownloadError('EK-3 indirilemedi.'))}>
              Excel olarak indir
            </button>
          </div>
          {!ek3 && <p className="muted small" role="status">EK-3 açılıyor…</p>}
          {ek3 && (
            <table className="ek3-table"><tbody>
              {ek3.map((r) => <tr key={r.label}><th>{r.label}</th><td>{r.value || '—'}</td></tr>)}
            </tbody></table>
          )}
        </div>
      )}
      {current && (
        <div className="doc-frame">
          {!url && !err && <p className="muted small" role="status">Belge açılıyor…</p>}
          {err && <p className="error">{err}</p>}
          {url && (url.type.startsWith('image/')
            ? <img src={url.src} alt={current.original_name} />
            : <iframe src={`${url.src}#view=FitH&navpanes=0`} title={current.original_name} />)}
        </div>
      )}
    </div>
  )
}

/** Geçmişte bilgi taşımayan kendiliğinden eklenmiş notlar. */
const AUTO_NOTE = /^(Toplu gönderim #\d+|Öğrenci (defteri )?düzeltip yeniden gönderdi)$/

export function History({ app, student = false, newestFirst = false }: { app: Application; student?: boolean; newestFirst?: boolean }) {
  const events = app.events.filter((e) => e.to_status !== 'taslak' && (!student || e.to_status !== 'buroya_gonderildi'))
  if (newestFirst) events.reverse()
  return (
    <ul className="history">
      {events.map((e, i) => (
        <li key={i}>
          <span className="muted small">{fmtDateTime(e.created_at)}</span> {STATUS_LABELS[e.to_status]}
          {e.note && !AUTO_NOTE.test(e.note) && <div className="note">{e.note}</div>}
        </li>
      ))}
    </ul>
  )
}
