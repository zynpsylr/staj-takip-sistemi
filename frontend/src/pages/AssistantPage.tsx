import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, fmtDateTime, type ChatQuestion, type ChatSource, type QuestionStatus } from '../api'
import { useAuth } from '../App'
import { QuestionBadge, RichText, Sources } from '../components/ChatParts'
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
/** Bildirimden gelinen soru: komisyonun cevabı sohbetin üstünde gösterilir. */
function AnsweredQuestion({ id, onClose }: { id: number; onClose: () => void }) {
  const [q, setQ] = useState<ChatQuestion | null>(null)
  useEffect(() => {
    api<ChatQuestion[]>('/api/chat/questions').then((all) => setQ(all.find((x) => x.id === id) ?? null)).catch(() => setQ(null))
  }, [id])
  if (!q) return null
  return (
    <div className="card qcard hl answered">
      <div className="row-between">
        <strong>{q.question}</strong>
        <QuestionBadge status={q.status} />
      </div>
      <p className="small muted">{fmtDateTime(q.created_at)}</p>
      {q.teacher_answer && (
        <div className="teacher-answer">
          <span className="small">Komisyonun cevabı</span>
          <RichText text={q.teacher_answer} plain />
        </div>
      )}
      {q.status === 'dogrulandi' && <p className="ok small">Komisyon asistanın cevabını doğru buldu.</p>}
      {q.status === 'hocaya_iletildi' && <p className="small muted">Komisyon cevapladığında bildirim alacaksın.</p>}
      <details className="assistant-answer" open={!q.teacher_answer}>
        <summary>Asistanın cevabı</summary>
        <RichText text={q.answer} plain />
      </details>
      <div><button type="button" className="link" onClick={onClose}>Kapat</button></div>
    </div>
  )
}

/** Staj asistanı: staj belgeleri üzerinde soru-cevap (RAG). */
export default function AssistantPage() {
  const { user } = useAuth()
  const student = user?.role === 'student'
  const [params, setParams] = useSearchParams()
  const highlight = Number(params.get('soru')) || null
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
            Cevaplayamadığı soruyu staj komisyonuna iletir.
          </p>
          {student && (
            <p className="muted small">
              Kendi stajlarınla ilgili sorular için başvurularının durumunu, tarihlerini, gün sayısını ve işyeri adını
              kullanır. T.C. kimlik no, telefon, adres, banka ve IBAN bilgilerin yapay zekâya gönderilmez. Soruların
              staj komisyonu tarafından görülebilir.
            </p>
          )}
        </div>
        {messages.length > 0 && <button type="button" className="secondary" onClick={clear}>Yeni sohbet</button>}
      </div>

      {student && highlight && <AnsweredQuestion id={highlight} onClose={() => setParams({})} />}

      <div className="chat card">
        <div className="chat-log" aria-live="polite">
          {messages.length === 0 && (
            <div className="chat-empty"><p className="muted">Stajla ilgili sorunu aşağıya yaz.</p></div>
          )}
          {messages.map((m, i) => (
            <div key={i} ref={i === messages.length - 1 ? lastRef : undefined} className={`bubble ${m.role}${m.error ? ' err' : ''}`}>
              {m.role === 'user' ? <p>{m.content}</p> : <RichText text={m.content} plain />}
              {m.ai === false && m.sources && <Sources sources={m.sources} open />}
              {m.status && m.status !== 'cevaplandi' && <div className="bubble-foot"><QuestionBadge status={m.status} /></div>}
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
    </div>
  )
}
