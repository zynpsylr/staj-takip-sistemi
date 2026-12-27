import { Fragment, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, fmtDate, fmtDateTime, type ChatQuestion, type ChatSource, type QuestionStatus } from '../api'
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
  teacherAnswer?: string | null
  at?: string
}

interface ChatReply {
  answer: string
  sources: ChatSource[]
  ai: boolean
  question_id: number | null
  question_status: QuestionStatus | null
}

const STORE = 'staj-asistani'
const PAGE = 30
/** Modele yalnızca son birkaç mesaj gider; uzun geçmiş cevabı yavaşlatmasın, karıştırmasın. */
const MODEL_HISTORY = 6

/** Sunucudaki konuşma kaydını sohbet balonlarına çevirir (soru + asistanın cevabı + varsa komisyonun cevabı). */
const toMsgs = (qs: ChatQuestion[]): Msg[] => qs.flatMap((q) => [
  { role: 'user' as const, content: q.question, at: q.created_at, questionId: q.id },
  { role: 'assistant' as const, content: q.answer, sources: q.sources ?? undefined, ai: q.ai, questionId: q.id,
    status: q.status, teacherAnswer: q.teacher_answer, at: q.created_at },
])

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

/** Staj asistanı: staj belgeleri üzerinde soru-cevap (RAG).
 * Öğrencinin konuşması sunucuda tek bir konuşma olarak kalır; komisyonun denemeleri yalnızca bu sekmede durur. */
export default function AssistantPage() {
  const { user } = useAuth()
  const student = user?.role === 'student'
  const [params, setParams] = useSearchParams()
  const highlight = Number(params.get('soru')) || null
  const [messages, setMessages] = useState<Msg[]>(() => {
    if (student) return []
    try { return JSON.parse(sessionStorage.getItem(STORE) ?? '[]') } catch { return [] }
  })
  const [loaded, setLoaded] = useState(!student)
  const [hasOlder, setHasOlder] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const logRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const lastRef = useRef<HTMLDivElement>(null)
  const hlRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const keepScroll = useRef<number | null>(null)

  useEffect(() => {
    if (!student) return
    api<ChatQuestion[]>(`/api/chat/history?limit=${PAGE}`).then((qs) => {
      setMessages(toMsgs(qs))
      setHasOlder(qs.length === PAGE)
    }).catch(() => setMessages([])).finally(() => setLoaded(true))
  }, [student])

  useEffect(() => {
    if (!student) sessionStorage.setItem(STORE, JSON.stringify(messages))
    if (keepScroll.current !== null && logRef.current) {
      // Eski mesajlar üste eklendi: ekranda duran mesaj yerinden oynamasın.
      logRef.current.scrollTop = logRef.current.scrollHeight - keepScroll.current
      keepScroll.current = null
      return
    }
    if (hlRef.current) { hlRef.current.scrollIntoView({ block: 'center' }); return }
    // Yeni cevabın başı görünsün; uzun cevap soruyu ekrandan itmesin.
    const last = messages[messages.length - 1]
    if (!busy && last?.role === 'assistant' && !last.at) lastRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    else endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, busy, student])

  async function loadOlder() {
    const oldest = messages.find((m) => m.questionId)?.questionId
    if (!oldest || loadingOlder || !hasOlder) return
    setLoadingOlder(true)
    try {
      const qs = await api<ChatQuestion[]>(`/api/chat/history?limit=${PAGE}&before=${oldest}`)
      keepScroll.current = logRef.current ? logRef.current.scrollHeight - logRef.current.scrollTop : null
      setHasOlder(qs.length === PAGE)
      setMessages((ms) => [...toMsgs(qs), ...ms])
    } finally {
      setLoadingOlder(false)
    }
  }

  async function send(text: string) {
    const message = text.trim()
    if (!message || busy) return
    const history = messages.filter((m) => !m.error).slice(-MODEL_HISTORY).map(({ role, content }) => ({ role, content }))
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

  async function clear() {
    if (student) {
      if (!window.confirm('Asistanla bütün konuşma geçmişin silinsin mi? Bu geri alınamaz.')) return
      await api('/api/chat/history', { method: 'DELETE' })
      setHasOlder(false)
      setParams({})
    } else {
      sessionStorage.removeItem(STORE)
    }
    setMessages([])
  }

  const inLog = highlight !== null && messages.some((m) => m.questionId === highlight)
  const today = fmtDate(new Date().toISOString())
  const dayOf = (m: Msg) => (m.at ? fmtDate(m.at) : today)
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
              kullanır. T.C. kimlik no, telefon, adres, banka ve IBAN bilgilerin yapay zekâya gönderilmez. Konuşman
              saklanır ve staj komisyonu sorularını görebilir; geçmişi istediğin zaman silebilirsin.
            </p>
          )}
        </div>
        {messages.length > 0 && (
          <button type="button" className="secondary" onClick={clear}>{student ? 'Geçmişi sil' : 'Yeni sohbet'}</button>
        )}
      </div>

      {student && highlight && loaded && !inLog && <AnsweredQuestion id={highlight} onClose={() => setParams({})} />}

      <div className="chat card">
        <div className="chat-log" aria-live="polite" ref={logRef}
          onScroll={(e) => { if (e.currentTarget.scrollTop < 40) loadOlder() }}>
          {hasOlder && (
            <button type="button" className="link older" disabled={loadingOlder} onClick={loadOlder}>
              {loadingOlder ? 'Yükleniyor…' : 'Daha eski mesajlar'}
            </button>
          )}
          {loaded && messages.length === 0 && (
            <div className="chat-empty"><p className="muted">Stajla ilgili sorunu aşağıya yaz.</p></div>
          )}
          {messages.map((m, i) => {
            const day = dayOf(m)
            const prevUser = messages.slice(0, i).findLast((x) => x.role === 'user')
            const sep = m.role === 'user' && (!prevUser || dayOf(prevUser) !== day) ? day : null
            const hl = m.role === 'user' && m.questionId === highlight
            return (
              <Fragment key={i}>
                {sep && <div className="day-sep">{sep === today ? 'Bugün' : sep}</div>}
                <div ref={hl ? hlRef : i === messages.length - 1 ? lastRef : undefined}
                  className={`bubble ${m.role}${m.error ? ' err' : ''}${hl ? ' hl' : ''}`}>
                  {m.role === 'user' ? <p>{m.content}</p> : <RichText text={m.content} plain />}
                  {m.ai === false && m.sources && m.sources.length > 0 && !m.at && <Sources sources={m.sources} open />}
                  {m.status && !['cevaplandi', 'dogrulandi'].includes(m.status) && !m.teacherAnswer && <div className="bubble-foot"><QuestionBadge status={m.status} /></div>}
                </div>
                {m.teacherAnswer && (
                  <div className="bubble teacher">
                    <span className="small">Komisyonun cevabı{m.status === 'duzeltildi' ? ' (asistanın cevabı düzeltildi)' : ''}</span>
                    <RichText text={m.teacherAnswer} plain />
                  </div>
                )}
                {m.status === 'dogrulandi' && <div className="verified small">✓ Komisyon bu cevabı doğru buldu.</div>}
              </Fragment>
            )
          })}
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
