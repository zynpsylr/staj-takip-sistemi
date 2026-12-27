import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, ApiError, fmtDateTime, getToken, type ChatQuestion, type FaqEntry, type QuestionStatus } from '../api'
import { QuestionBadge, RichText, Sources } from '../components/ChatParts'
import { ConfirmDialog } from '../components/ConfirmDialog'
import './AssistantPage.css'

type Tab = 'iletilen' | 'asistan' | 'sonuclanan' | 'konu_disi' | 'sss'
type Action = 'cevapla' | 'dogrula' | 'duzelt' | 'konu_disi'

const TABS: { id: Tab; label: string; statuses: QuestionStatus[]; empty: string }[] = [
  { id: 'iletilen', label: 'Cevap bekleyen', statuses: ['hocaya_iletildi'], empty: 'Komisyona iletilmiş, cevap bekleyen soru yok.' },
  { id: 'asistan', label: 'Asistanın cevapları', statuses: ['cevaplandi'], empty: 'İncelenecek asistan cevabı yok.' },
  { id: 'sonuclanan', label: 'Sonuçlanan', statuses: ['hoca_cevapladi', 'dogrulandi', 'duzeltildi'], empty: 'Henüz sonuçlanan soru yok.' },
  { id: 'konu_disi', label: 'Konu dışı', statuses: ['konu_disi'], empty: 'Konu dışı soru yok.' },
  { id: 'sss', label: 'Sık sorulanlar', statuses: [], empty: '' },
]

const query = (statuses: QuestionStatus[]) => statuses.map((s) => `status=${s}`).join('&')

/** Hocanın cevabını onaylarken soruyu kişisel bilgiden arındırıp sık sorulanlara ekleme kutusu. */
function FaqShare({ question, answer, value, onChange }: {
  question: string; answer: string
  value: { on: boolean; q: string; a: string }
  onChange: (v: { on: boolean; q: string; a: string }) => void
}) {
  return (
    <div className="faq-share">
      <label>
        <input type="checkbox" checked={value.on}
          onChange={(e) => onChange({ on: e.target.checked, q: value.q || question, a: value.a || answer })} />
        Sık sorulanlara ekle (asistan bundan sonra bu cevabı kaynak olarak kullanır)
      </label>
      {value.on && <>
        <p className="small muted">
          Diğer öğrenciler bu metni kaynak olarak görebilir. Ad, numara, şirket adı gibi kişisel bilgileri çıkarıp soruyu
          genel hâle getir.
        </p>
        <input value={value.q} maxLength={1000} aria-label="Sık sorulan soru" onChange={(e) => onChange({ ...value, q: e.target.value })} />
        <textarea rows={3} value={value.a} maxLength={4000} aria-label="Sık sorulan cevap" onChange={(e) => onChange({ ...value, a: e.target.value })} />
      </>}
    </div>
  )
}

function QuestionCard({ q, highlight, onDone }: { q: ChatQuestion; highlight: boolean; onDone: () => void }) {
  const [mode, setMode] = useState<Action | null>(null)
  const [answer, setAnswer] = useState('')
  const [faq, setFaq] = useState({ on: false, q: '', a: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (highlight) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, [highlight])

  const open = (m: Action) => {
    setMode(m)
    setError('')
    setAnswer(m === 'duzelt' ? q.answer : '')
    setFaq({ on: false, q: '', a: '' })
  }

  async function submit(action: Action, e?: FormEvent) {
    e?.preventDefault()
    setBusy(true)
    setError('')
    const text = action === 'dogrula' ? q.answer : answer
    try {
      await api(`/api/review/questions/${q.id}`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          answer: action === 'cevapla' || action === 'duzelt' ? answer : undefined,
          faq_question: faq.on && action !== 'konu_disi' ? faq.q || q.question : undefined,
          faq_answer: faq.on && action !== 'konu_disi' ? faq.a || text : undefined,
        }),
      })
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const waiting = q.status === 'hocaya_iletildi'
  const canReview = q.status === 'cevaplandi' || q.status === 'dogrulandi'
  return (
    <div ref={ref} className={`card qcard${highlight ? ' hl' : ''}`}>
      <div className="row-between">
        <strong>{q.question}</strong>
        <QuestionBadge status={q.status} />
      </div>
      <p className="small muted">{q.student_name} · {fmtDateTime(q.created_at)}{q.answered_at ? ` · sonuçlandı ${fmtDateTime(q.answered_at)}` : ''}</p>
      {q.student_note && <p className="student-note small"><strong>Öğrencinin notu:</strong> {q.student_note}</p>}
      {q.teacher_answer && (
        <div className="teacher-answer">
          <span className="small">Komisyonun cevabı</span>
          <RichText text={q.teacher_answer} />
        </div>
      )}
      <details className="assistant-answer" open={!waiting && !q.teacher_answer}>
        <summary>Asistanın cevabı</summary>
        <RichText text={q.answer} />
        {q.sources && <Sources sources={q.sources} open={false} />}
      </details>
      {q.faq_id && <p className="small ok">Sık sorulanlara eklendi.</p>}

      {mode === null && (waiting || canReview) && (
        <div className="row">
          {waiting && <button type="button" onClick={() => open('cevapla')}>Cevapla</button>}
          {q.status === 'cevaplandi' && <button type="button" onClick={() => open('dogrula')}>Doğru</button>}
          {canReview && <button type="button" className="secondary" onClick={() => open('duzelt')}>Düzelt</button>}
          {q.status !== 'dogrulandi' && <button type="button" className="secondary" disabled={busy} onClick={() => submit('konu_disi')}>Konu dışı</button>}
        </div>
      )}

      {mode === 'dogrula' && (
        <form className="review-form" onSubmit={(e) => submit('dogrula', e)}>
          <FaqShare question={q.question} answer={q.answer} value={faq} onChange={setFaq} />
          <div className="row">
            <button type="submit" disabled={busy}>Doğru olarak işaretle</button>
            <button type="button" className="secondary" onClick={() => setMode(null)}>Vazgeç</button>
          </div>
        </form>
      )}
      {(mode === 'cevapla' || mode === 'duzelt') && (
        <form className="review-form" onSubmit={(e) => submit(mode, e)}>
          <textarea rows={4} required maxLength={4000} value={answer} autoFocus aria-label="Cevap"
            placeholder={mode === 'cevapla' ? 'Öğrenciye cevabın…' : 'Doğru cevap…'} onChange={(e) => setAnswer(e.target.value)} />
          <FaqShare question={q.question} answer={answer} value={faq} onChange={setFaq} />
          <div className="row">
            <button type="submit" disabled={busy || !answer.trim()}>{mode === 'cevapla' ? 'Cevabı gönder' : 'Düzeltmeyi gönder'}</button>
            <button type="button" className="secondary" onClick={() => setMode(null)}>Vazgeç</button>
          </div>
        </form>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  )
}

function FaqItem({ f, onChange }: { f: FaqEntry; onChange: () => void }) {
  const [edit, setEdit] = useState(false)
  const [q, setQ] = useState(f.question)
  const [a, setA] = useState(f.answer)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault()
    try {
      await api(`/api/review/faq/${f.id}`, { method: 'PUT', body: JSON.stringify({ question: q, answer: a }) })
      setEdit(false)
      onChange()
    } catch (err) { setError((err as Error).message) }
  }
  async function remove() {
    setConfirming(false)
    await api(`/api/review/faq/${f.id}`, { method: 'DELETE' }).catch(() => undefined)
    onChange()
  }
  if (edit)
    return (
      <form className="card qcard review-form" onSubmit={save}>
        <input value={q} required minLength={3} maxLength={1000} aria-label="Soru" onChange={(e) => setQ(e.target.value)} />
        <textarea rows={3} value={a} required maxLength={4000} aria-label="Cevap" onChange={(e) => setA(e.target.value)} />
        <div className="row">
          <button type="submit">Kaydet</button>
          <button type="button" className="secondary" onClick={() => setEdit(false)}>Vazgeç</button>
          {error && <span className="error small">{error}</span>}
        </div>
      </form>
    )
  return (
    <div className="card qcard">
      <div className="row-between">
        <strong>{f.question}</strong>
        <span className="badge">{f.origin === 'excel' ? 'Excel' : 'Komisyon'}</span>
      </div>
      <RichText text={f.answer} />
      <div className="row">
        <button type="button" className="link" onClick={() => setEdit(true)}>Düzenle</button>
        <button type="button" className="link" onClick={() => setConfirming(true)}>Kaldır</button>
      </div>
      <ConfirmDialog open={confirming} title="Sık sorulanlardan kaldırılsın mı?"
        message="Asistan bu cevabı artık kaynak olarak kullanmaz." confirmLabel="Kaldır"
        onConfirm={remove} onCancel={() => setConfirming(false)} />
    </div>
  )
}

/** Sık sorulanlar: asistanın "Komisyonun önceki cevabı" kaynağı. Elle ekleme ve Excel'den toplu ekleme. */
function FaqPanel() {
  const [items, setItems] = useState<FaqEntry[] | null>(null)
  const [q, setQ] = useState('')
  const [a, setA] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => { api<FaqEntry[]>('/api/review/faq').then(setItems).catch(() => setItems([])) }, [])
  useEffect(load, [load])

  async function add(e: FormEvent) {
    e.preventDefault()
    try {
      await api('/api/review/faq', { method: 'POST', body: JSON.stringify({ question: q, answer: a }) })
      setQ(''); setA(''); setMsg('Eklendi.')
      load()
    } catch (err) { setMsg((err as Error).message) }
  }

  async function upload(file: File) {
    setBusy(true)
    setMsg('')
    const body = new FormData()
    body.append('file', file)
    try {
      const res = await fetch('/api/review/faq/import', { method: 'POST', body, headers: { Authorization: `Bearer ${getToken()}` } })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new ApiError(typeof data.detail === 'string' ? data.detail : 'Dosya yüklenemedi.')
      setMsg(`${data.added} soru eklendi${data.skipped ? `, ${data.skipped} tanesi zaten vardı` : ''}.`)
      load()
    } catch (err) {
      setMsg((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="qlist">
      <div className="card qcard">
        <strong>Sık sorulanlar asistana kaynak olur</strong>
        <p className="small muted">
          Asistan bir soruyu cevaplarken önce buradaki komisyon cevaplarına bakar ve kaynak olarak "Komisyonun önceki
          cevabı" gösterir. Öğrencilerin kendi soruları buraya otomatik gelmez; yalnızca sizin eklediğiniz metin kullanılır.
        </p>
        <form className="review-form" onSubmit={add}>
          <input value={q} required minLength={3} maxLength={1000} placeholder="Soru" aria-label="Soru" onChange={(e) => setQ(e.target.value)} />
          <textarea rows={3} value={a} required maxLength={4000} placeholder="Cevap" aria-label="Cevap" onChange={(e) => setA(e.target.value)} />
          <div className="row">
            <button type="submit">Ekle</button>
            <label className="button secondary">
              {busy ? 'Yükleniyor…' : 'Excel’den ekle (.xlsx)'}
              <input type="file" accept=".xlsx" hidden disabled={busy}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
            </label>
            {msg && <span className="small muted">{msg}</span>}
          </div>
          <p className="small muted">Excel'de "Soru" ve "Cevap" başlıklı sütunlar aranır; başlık yoksa ilk iki sütun kullanılır.</p>
        </form>
      </div>
      {items === null ? <p className="muted">Yükleniyor…</p>
        : items.length === 0 ? <p className="muted">Henüz sık sorulan eklenmedi.</p>
          : items.map((f) => <FaqItem key={f.id} f={f} onChange={load} />)}
    </div>
  )
}

/** Komisyon: staj asistanına sorulan öğrenci soruları. */
export default function QuestionsPage() {
  const [params, setParams] = useSearchParams()
  const highlight = Number(params.get('soru')) || null
  const [tab, setTab] = useState<Tab>((params.get('sekme') as Tab) || 'iletilen')
  const [items, setItems] = useState<ChatQuestion[] | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const current = TABS.find((t) => t.id === tab) ?? TABS[0]

  const load = useCallback(() => {
    api<Record<string, number>>('/api/review/questions/counts').then(setCounts).catch(() => undefined)
    if (current.id === 'sss') return
    api<ChatQuestion[]>(`/api/review/questions?${query(current.statuses)}`).then(setItems).catch(() => setItems([]))
  }, [current])
  useEffect(load, [load])

  // Bildirimden gelen soru hangi sekmedeyse oraya geç.
  useEffect(() => {
    if (!highlight) return
    api<ChatQuestion[]>('/api/review/questions').then((all) => {
      const q = all.find((x) => x.id === highlight)
      const t = q && TABS.find((x) => x.statuses.includes(q.status))
      if (t) setTab(t.id)
    }).catch(() => undefined)
  }, [highlight])

  const select = (t: Tab) => {
    setItems(null)
    setTab(t)
    setParams(t === 'iletilen' ? {} : { sekme: t })
  }
  const count = (t: (typeof TABS)[number]) => t.statuses.reduce((n, s) => n + (counts[s] ?? 0), 0)

  return (
    <div className="assistant">
      <div className="page-head">
        <div>
          <h1>Öğrenci soruları</h1>
          <p className="muted small">
            Öğrencilerin staj asistanına sorduğu sorular. Asistanın cevaplayamadığı ya da öğrencinin yetersiz bulduğu
            sorular "Cevap bekleyen" sekmesine düşer. Cevapladığınızda, doğruladığınızda ya da düzelttiğinizde öğrenciye
            bildirim gider.
          </p>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => select(t.id)}>
            {t.label}{t.statuses.length > 0 && <span className="tab-state">{count(t)}</span>}
          </button>
        ))}
      </div>
      {tab === 'sss' ? <FaqPanel /> : items === null ? <p className="muted">Yükleniyor…</p>
        : items.length === 0 ? <div className="card"><p className="muted">{current.empty}</p></div>
          : (
            <div className="qlist">
              {items.map((q) => <QuestionCard key={q.id} q={q} highlight={q.id === highlight} onDone={load} />)}
            </div>
          )}
    </div>
  )
}
