import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, fmtDateTime, type ChatQuestion, type ChatSource, type QuestionStatus } from '../api'
import { useAuth } from '../App'
import { QuestionBadge, RichText, Sources } from '../components/ChatParts'
import { ViewSwitch } from '../components/ViewSwitch'
import './AssistantPage.css'

interface Msg {
  role: 'user' | 'assistant'
  content: string
  sources?: ChatSource[]
  ai?: boolean
  error?: boolean
  questionId?: number | null
  status?: QuestionStatus | null
}

interface ChatReply {
  answer: string
  sources: ChatSource[]
  ai: boolean
  question_id: number | null
  question_status: QuestionStatus | null
}

const STORE = 'staj-asistani'
const MY_SUGGESTIONS = [
  'Başvurum ne durumda, sıradaki adımım ne?',
  'Toplam kaç staj günüm eksik?',
]
const SUGGESTIONS = [
  'Toplam kaç gün staj yapmam gerekiyor?',
  'Cumartesi günleri staj gününe sayılır mı?',
  'Staj defterini ne zaman ve nasıl teslim ederim?',
  'Ücretli stajda hangi formları doldurmalıyım?',
  'Sorumlu mühendis olmayan bir yerde staj yapabilir miyim?',
  'Bahar dönemi final sınavları ne zaman?',
]

/** Öğrenci asistanın cevabını yetersiz bulursa soruyu (isteğe bağlı notla) komisyona iletir. */
function AskTeacher({ questionId, onDone }: { questionId: number; onDone: (status: QuestionStatus) => void }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!open)
    return <button type="button" className="link" onClick={() => setOpen(true)}>Cevap yetmedi, hocaya sor</button>
  async function submit() {
    setBusy(true)
    setError('')
    try {
      const q = await api<ChatQuestion>(`/api/chat/questions/${questionId}/forward`, { method: 'POST', body: JSON.stringify({ note }) })
      onDone(q.status)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ask-form">
      <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="İstersen hocaya bir not ekle (ör. benim durumum farklı çünkü…)" aria-label="Hocaya not" />
      <div className="row">
        <button type="button" disabled={busy} onClick={submit}>Komisyona ilet</button>
        <button type="button" className="secondary" onClick={() => setOpen(false)}>Vazgeç</button>
        {error && <span className="error small">{error}</span>}
      </div>
    </div>
  )
}

/** Öğrencinin asistana sorduğu sorular ve komisyonun cevapları. */
function MyQuestions({ highlight }: { highlight: number | null }) {
  const [items, setItems] = useState<ChatQuestion[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { api<ChatQuestion[]>('/api/chat/questions').then(setItems).catch(() => setItems([])) }, [])
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, [items])
  if (items === null) return <p className="muted">Yükleniyor…</p>
  if (!items.length) return <div className="card"><p className="muted">Henüz asistana soru sormadın.</p></div>
  return (
    <div className="qlist">
      {items.map((q) => (
        <div key={q.id} ref={q.id === highlight ? ref : undefined} className={`card qcard${q.id === highlight ? ' hl' : ''}`}>
          <div className="row-between">
            <strong>{q.question}</strong>
            <QuestionBadge status={q.status} />
          </div>
          <p className="small muted">{fmtDateTime(q.created_at)}</p>
          {q.teacher_answer && (
            <div className="teacher-answer">
              <span className="small">Komisyonun cevabı</span>
              <RichText text={q.teacher_answer} />
            </div>
          )}
          {q.status === 'dogrulandi' && <p className="ok small">Komisyon asistanın cevabını doğru buldu.</p>}
          {q.status === 'hocaya_iletildi' && <p className="small muted">Komisyon cevapladığında bildirim alacaksın.</p>}
          <details className="assistant-answer" open={!q.teacher_answer}>
            <summary>Asistanın cevabı</summary>
            <RichText text={q.answer} />
          </details>
        </div>
      ))}
    </div>
  )
}

/** Staj asistanı: staj belgeleri üzerinde soru-cevap (RAG). */
export default function AssistantPage() {
  const { user } = useAuth()
  const student = user?.role === 'student'
  const suggestions = student ? [...MY_SUGGESTIONS, ...SUGGESTIONS.slice(0, 4)] : SUGGESTIONS
  const [params, setParams] = useSearchParams()
  const highlight = Number(params.get('soru')) || null
  const showMine = student && (params.get('sekme') === 'sorularim' || highlight !== null)
  const [messages, setMessages] = useState<Msg[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(STORE) ?? '[]') } catch { return [] }
  })
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const lastRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    sessionStorage.setItem(STORE, JSON.stringify(messages))
    // Yeni cevabın başı görünsün; uzun kaynak listesi soruyu ekrandan itmesin.
    const last = messages[messages.length - 1]
    if (!busy && last?.role === 'assistant') lastRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    else endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, busy])

  async function send(text: string) {
    const message = text.trim()
    if (!message || busy) return
    const history = messages.filter((m) => !m.error).map(({ role, content }) => ({ role, content }))
    setMessages((ms) => [...ms, { role: 'user', content: message }])
    setInput('')
    setBusy(true)
    try {
      const r = await api<ChatReply>('/api/chat', { method: 'POST', body: JSON.stringify({ message, history }) })
      setMessages((ms) => [...ms, {
        role: 'assistant', content: r.answer, sources: r.sources, ai: r.ai, questionId: r.question_id, status: r.question_status,
      }])
    } catch (e) {
      setMessages((ms) => [...ms, { role: 'assistant', content: (e as Error).message, error: true }])
    } finally {
      setBusy(false)
      inputRef.current?.focus()
    }
  }

  function setStatus(index: number, status: QuestionStatus) {
    setMessages((ms) => ms.map((m, i) => (i === index ? { ...m, status } : m)))
  }

  function clear() {
    setMessages([])
    sessionStorage.removeItem(STORE)
  }

  return (
    <div className="assistant">
      <div className="page-head">
        <div>
          <h1>Staj asistanı</h1>
          <p className="muted small">
            Staj yönergesi, el kitabı, akademik takvim, staj formları ve komisyonun önceki cevaplarına göre cevap verir.
            Her cevabın altında kaynağı görünür. Cevaplayamadığı soruyu staj komisyonuna iletir.
          </p>
          {student && (
            <p className="muted small">
              Kendi stajlarınla ilgili sorular için başvurularının durumunu, tarihlerini, gün sayısını ve işyeri adını
              kullanır. T.C. kimlik no, telefon, adres, banka ve IBAN bilgilerin yapay zekâya gönderilmez. Soruların
              staj komisyonu tarafından görülebilir.
            </p>
          )}
        </div>
        {!showMine && messages.length > 0 && <button type="button" className="secondary" onClick={clear}>Yeni sohbet</button>}
      </div>

      {student && (
        <ViewSwitch label="Asistan görünümü" options={[
          { label: 'Sohbet', active: !showMine, onSelect: () => setParams({}) },
          { label: 'Sorularım', active: showMine, onSelect: () => setParams({ sekme: 'sorularim' }) },
        ]} />
      )}

      {showMine ? <MyQuestions highlight={highlight} /> : (
        <div className="chat card">
          <div className="chat-log" aria-live="polite">
            {messages.length === 0 && (
              <div className="chat-empty">
                <p className="muted">Örnek sorular:</p>
                <div className="suggestions">
                  {suggestions.map((q) => (
                    <button type="button" key={q} className="secondary" onClick={() => send(q)}>{q}</button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} ref={i === messages.length - 1 ? lastRef : undefined} className={`bubble ${m.role}${m.error ? ' err' : ''}`}>
                {m.role === 'user' ? <p>{m.content}</p> : <RichText text={m.content} />}
                {m.sources && <Sources sources={m.sources} open={m.ai === false} />}
                {m.status && m.status !== 'cevaplandi' && <div className="bubble-foot"><QuestionBadge status={m.status} /></div>}
                {m.status === 'cevaplandi' && m.questionId && (
                  <div className="bubble-foot"><AskTeacher questionId={m.questionId} onDone={(s) => setStatus(i, s)} /></div>
                )}
              </div>
            ))}
            {busy && <div className="bubble assistant typing" aria-label="Asistan yazıyor"><span /><span /><span /></div>}
            <div ref={endRef} />
          </div>

          <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(input) }}>
            <textarea ref={inputRef} rows={1} value={input} maxLength={1000} placeholder="Stajla ilgili sorunu yaz…"
              aria-label="Soru" onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) }
              }} />
            <button type="submit" disabled={busy || !input.trim()}>Gönder</button>
          </form>
        </div>
      )}
    </div>
  )
}
