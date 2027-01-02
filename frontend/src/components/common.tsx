import { useEffect, useState } from 'react'
import { STATUS_LABELS, download, getToken, fmtDateTime, type Application, type Check, type Doc, type Status } from '../api'

/** Büroya gönderim komisyonun iç adımıdır; öğrenci onaydan sonra yalnızca "Onaylandı" görür. */
/** Öğrencinin gördüğü durum: büroya gönderim ve danışmana aktarım hocanın işidir, öğrenciye yansımaz. */
const forStudent = (status: Status): Status => (status === 'buroya_gonderildi' ? 'onaylandi' : status === 'aktarildi' ? 'staj_onaylandi' : status)

/** Durum etiketi aşama çubuğundaki adla aynı (ör. "Staj"); ara durumlar yalnızca işlem geçmişinde görünür. */
export function StatusBadge({ status: real, student = false }: { status: Status; student?: boolean }) {
  const status = student ? forStudent(real) : real
  return <span className={`badge badge-${status}`}>{badgeLabel(status)}</span>
}

/** Komisyonun gördüğü etiket: "Staj" yerine büro gönderiminin durumu. Başka aşamadaysa bekleyen gönderim ayrıca yazar. */
export function CommissionBadge({ app }: { app: Application }) {
  const inStaj = badgeLabel(app.status) === 'Staj'
  return (
    <>
      {(!inStaj || !app.bureau_state) && <StatusBadge status={app.status} />}
      {app.bureau_state === 'bekliyor' && <span className="badge badge-onaylandi">Büroya gönderilecek</span>}
      {app.bureau_state === 'gonderildi' && inStaj && <span className="badge badge-buroya_gonderildi">Büroya gönderildi</span>}
    </>
  )
}

function badgeLabel(status: Status) {
  if (status === 'taslak') return 'Taslak'
  if (WARN.includes(status)) return STATUS_LABELS[status]
  return STUDENT_PHASES[phaseOf(STUDENT_PHASES, status)]?.title ?? STATUS_LABELS[status]
}

interface Phase { title: string; statuses: Status[]; hint: Partial<Record<Status, string>> }

/** Staj süreci: başvurudan stajın onaylanmasına kadar altı aşama (komisyonun gördüğü). */
const PHASES: Phase[] = [
  { title: 'Başvuru formları', statuses: ['taslak', 'duzeltme_istendi'],
    hint: { taslak: 'Formları doldur, imzalat, yükle ve gönder.', duzeltme_istendi: 'Hoca düzeltme istedi: notu oku, düzeltip yeniden gönder.' } },
  { title: 'Hoca onayı', statuses: ['hoca_incelemesinde'], hint: { hoca_incelemesinde: 'Başvurun hocanın incelemesinde. Sonuç e-postayla da gelir.' } },
  { title: 'Staj bürosu ve SGK', statuses: ['onaylandi'], hint: {} },
  { title: 'Staj', statuses: ['buroya_gonderildi', 'imzali_belge_yuklendi', 'defter_bekleniyor'],
    hint: { defter_bekleniyor: 'Staj defterini yükleyip hocaya gönder; sicil fişini kapalı zarfla elden teslim et.' } },
  /** Defter gönderilince staj buraya geçer; hoca düzeltme isterse yine bu adımda kalır. */
  { title: 'Hoca incelemesi', statuses: ['defter_incelemede', 'defter_duzeltme_istendi'],
    hint: { defter_incelemede: 'Defterin hocanın incelemesinde.', defter_duzeltme_istendi: 'Hoca defterde düzeltme istedi: notu oku, yeniden yükle.' } },
  { title: 'Tamamlandı', statuses: ['staj_onaylandi', 'aktarildi'],
    hint: { staj_onaylandi: 'Staj süreci tamamlandı.', aktarildi: 'Staj süreci tamamlandı.' } },
]

const SGK_HINT = "Staja başlamadan önce e-Devlet'ten SGK girişini kontrol et."
/** Öğrencide büro aşaması yoktur: hoca onayından sonra doğrudan "Staj" aşaması gelir. */
const STUDENT_PHASES: Phase[] = PHASES.filter((p) => p.title !== 'Staj bürosu ve SGK').map((p) => (p.title === 'Staj'
  ? { ...p, statuses: ['onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi', 'defter_bekleniyor'],
      hint: { ...p.hint, onaylandi: SGK_HINT, buroya_gonderildi: SGK_HINT, imzali_belge_yuklendi: SGK_HINT } }
  : p))

const phaseOf = (phases: Phase[], status: Status) => phases.findIndex((p) => p.statuses.includes(status))
/** Öğrencinin ana sayfasındaki sıradaki adım. */
export const nextStep = (status: Status) => STUDENT_PHASES[phaseOf(STUDENT_PHASES, status)]?.hint[status] ?? ''
/** Öğrencinin gördüğü aşama adı (ör. "Staj"). */
export const studentPhase = (status: Status) => STUDENT_PHASES[phaseOf(STUDENT_PHASES, status)]?.title ?? ''
/** Öğrenci aşamaları (5 adım) ve bir durumun kaçıncı adımda olduğu (0'dan). */
export const STUDENT_PHASE_TITLES = STUDENT_PHASES.map((p) => p.title)
export const studentPhaseIndex = (status: Status) => phaseOf(STUDENT_PHASES, status)
const WARN: Status[] = ['duzeltme_istendi', 'defter_duzeltme_istendi']

/** Başvurunun süreçteki yeri: tamamlanan aşamalar yeşil tikli, şu anki aşama vurgulu. */
// Hoca ve öğrenci aynı beş aşamayı görür; büroya gönderim "Staj" aşamasının içinde, işlem geçmişinde yazar.
export function Stepper({ status, compact = false }: { status: Status; compact?: boolean; student?: boolean }) {
  const phases = STUDENT_PHASES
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
/** Uyarı veren maddeler sorun olarak yazılır ("geçerli" değil "geçersiz"). */
const PROBLEM_TITLES: Record<number, string> = {
  1: 'Form türü beklenenle uyuşmuyor olabilir',
  2: 'Sayfalar okunaklı olmayabilir ya da eksik',
  3: 'Öğrenci alanlarında eksik olabilir',
  4: 'T.C. kimlik numarası geçersiz',
  5: 'Cep telefonu geçersiz',
  6: 'E-posta adresi geçersiz',
  7: 'Başlangıç günü pazartesi değil',
  8: 'Sınav / bütünleme dönemiyle çakışıyor',
  9: 'Bitiş tarihi tutmuyor',
  10: 'İş günü sayısı uygun değil',
  11: 'Cumartesi tercihi ile gün sayısı tutmuyor',
  12: 'Dönem içi stajda haftada 3 günden az',
  14: 'İşletme alanlarında eksik olabilir',
  15: 'İşletmenin faaliyet alanı uygun olmayabilir',
  16: 'Mühendis sayısı ya da alanı eksik olabilir',
  17: 'İşletme yetkilisinin imzası eksik olabilir',
  18: 'Kaşe eksik ya da okunaksız olabilir',
  19: 'Öğrenci imzası eksik olabilir',
  20: 'Komisyon onay alanı boş değil',
  21: 'Ücretli stajda imzalı EK-2 yok',
  22: 'EK-3 alanlarında eksik var',
  23: 'Vergi / banka bilgileri ya da IBAN eksik',
  24: 'Belgedeki bilgiler başvuruyla uyuşmuyor olabilir',
}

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
            <li key={c.no}>{PROBLEM_TITLES[c.no] ?? c.title}{c.message ? `: ${c.message}` : ''}</li>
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
  rapor: 'Sağlık raporu',
}

/** Kayıtların adı: "Öğrenci adı - Şirket adı". */
export const appTitle = (a: Pick<Application, 'full_name' | 'company_name'>, fallback = 'Staj başvurusu') =>
  [a.full_name, a.company_name].filter(Boolean).join(' - ') || fallback

export const docLabel = (doc: Doc['kind'], kind: Application['kind']) =>
  doc === 'ek1' && kind === 'donem_ici' ? 'EK-1A (imzalı)' : DOC_LABELS[doc]

const FORM_KINDS: Doc['kind'][] = ['ek1', 'imzali_kabul', 'ek2']
const LATER: Doc['kind'][] = ['defter', 'sicil', 'transkript', 'rapor']

/** Belgeleri indirmeden sayfanın içinde gösterir. Yalnızca yüklenmiş belgeler görünür. */
export function DocumentViewer({ docs, kind, appId, studentNo, summaryUrl }: { docs: Doc[]; kind: Application['kind']; appId?: number; studentNo?: string; summaryUrl?: string }) {
  // Komisyonun imzaladığı belge, EK-1'in güncel hâlidir: ikisi ayrı ayrı gösterilmez.
  const signed = docs.some((d) => d.active && d.kind === 'imzali_kabul')
  const active = docs.filter((d) => d.active && !(signed && d.kind === 'ek1'))
  const hasDefter = active.some((d) => d.kind === 'defter')
  const label = (d: Doc) => docLabel(d.kind === 'imzali_kabul' ? 'ek1' : d.kind, kind)
  const [sel, setSel] = useState<string | null>(null)
  const [url, setUrl] = useState<{ src: string; type: string } | null>(null)
  const [downloadError, setDownloadError] = useState('')
  const [err, setErr] = useState('')
  const [ek3, setEk3] = useState<{ label: string; value: string }[] | null>(null)
  // Defter özeti yalnızca sekmesine tıklanınca istenir (YZ çağrısı gereksiz yere yapılmasın).
  const [summary, setSummary] = useState<{ pages: number; summary: string } | null>(null)
  const [summaryError, setSummaryError] = useState('')
  useEffect(() => {
    if (sel !== 'ozet' || !summaryUrl || summary) return
    setSummaryError('')
    fetch(summaryUrl, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setSummary)
      .catch(() => setSummaryError('Özet hazırlanamadı.'))
  }, [sel, summaryUrl, summary])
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

  const docTab = (d: Doc) => (
    <button key={d.id} className={sel === `doc-${d.id}` ? 'on' : ''}
      onClick={() => setSel(sel === `doc-${d.id}` ? null : `doc-${d.id}`)}>
      {label(d)}
    </button>
  )
  if (!active.length && !appId) return <p className="muted">Belge yok.</p>
  const current = active.find((d) => `doc-${d.id}` === sel)
  return (
    <div>
      <div className="doc-tabs">
        {/* Sıra: EK-1 (ve EK-2), EK-3, Staj defteri, sonra diğerleri ve defter özeti */}
        {active.filter((d) => FORM_KINDS.includes(d.kind)).map(docTab)}
        {appId && (
          <button type="button" className={sel === 'ek3' ? 'on' : ''} onClick={() => setSel(sel === 'ek3' ? null : 'ek3')}>
            EK-3
          </button>
        )}
        {active.filter((d) => !FORM_KINDS.includes(d.kind)).sort((a, b) => LATER.indexOf(a.kind) - LATER.indexOf(b.kind)).map(docTab)}
        {summaryUrl && hasDefter && (
          <button type="button" className={sel === 'ozet' ? 'on' : ''} onClick={() => setSel(sel === 'ozet' ? null : 'ozet')}>
            Defter özeti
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
      {sel === 'ozet' && (
        <div className="defter-summary doc-summary">
          {summaryError ? <p className="error">{summaryError}</p> : !summary ? <p className="muted small" role="status">Özet hazırlanıyor…</p> : (
            <>
              <strong>Staj defteri özeti{summary.pages ? `, ${summary.pages} sayfa` : ''}</strong>
              <p>{summary.summary}</p>
            </>
          )}
        </div>
      )}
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
            <div className="ek3-scroll" tabIndex={0} role="region" aria-label="EK-3 satırı">
              <table className="ek3-table">
                <thead><tr>{ek3.map((r) => <th key={r.label}>{r.label}</th>)}</tr></thead>
                <tbody><tr>{ek3.map((r) => <td key={r.label}>{r.value || '—'}</td>)}</tr></tbody>
              </table>
            </div>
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

const BUREAU_NOTE = 'Staj bürosuna gönderildi'

/** Geçmişte bilgi taşımayan kendiliğinden eklenmiş notlar. */
const AUTO_NOTE = /^(Toplu gönderim #\d+|Öğrenci (defteri )?düzeltip yeniden gönderdi)$/

export function History({ app, student = false, newestFirst = false }: { app: Application; student?: boolean; newestFirst?: boolean }) {
  // Durumu değiştirmeyen kayıtlar (sicil fişi teslimi, sonradan büroya gönderim) kendi notuyla başlık olur
  const info = (e: Application['events'][number]) => e.from_status === e.to_status && !!e.note
  const events = app.events.filter((e) => e.to_status !== 'taslak' && (!student || (
    info(e) ? e.note !== BUREAU_NOTE : !['buroya_gonderildi', 'aktarildi'].includes(e.to_status))))
  if (newestFirst) events.reverse()
  return (
    <ul className="history">
      {events.map((e, i) => (
        <li key={i}>
          <span className="muted small">{fmtDateTime(e.created_at)}</span> {info(e) ? e.note!.replace(/\.$/, '') : STATUS_LABELS[e.to_status]}
          {e.note && !info(e) && !AUTO_NOTE.test(e.note) && <div className="note">{e.note}</div>}
        </li>
      ))}
    </ul>
  )
}
