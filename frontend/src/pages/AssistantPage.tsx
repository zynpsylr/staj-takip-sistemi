import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, type ChatSource } from '../api'
import { useAuth } from '../App'
import './AssistantPage.css'

interface Msg {
  role: 'user' | 'assistant'
  content: string
  sources?: ChatSource[]
  ai?: boolean
  error?: boolean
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

/** "[1]" gibi atıfları küçük rozete çevirir; satır başındaki "-" ve "•" madde olur. */
function renderAnswer(text: string): ReactNode {
  const inline = (line: string) =>
    line.split(/(\[\d+(?:\s*,\s*\d+)*\]|[[(]Stajlarım[\])]|\*\*[^*]+\*\*)/g).map((part, i) => {
      if (/^[[(]Stajlarım[\])]$/.test(part)) return <sup key={i} className="cite mine" title="Sistemdeki kendi staj kayıtların">Stajlarım</sup>
      const cite = part.match(/^\[(\d+(?:\s*,\s*\d+)*)\]$/)
      if (cite) return cite[1].split(',').map((n) => <sup key={`${i}-${n}`} className="cite">{n.trim()}</sup>)
      if (part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
      return <Fragment key={i}>{part}</Fragment>
    })
  const blocks: ReactNode[] = []
  let items: string[] = []
  const flush = () => {
    if (items.length) blocks.push(<ul key={blocks.length}>{items.map((it, i) => <li key={i}>{inline(it)}</li>)}</ul>)
    items = []
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const bullet = line.match(/^(?:[-•*]|\d+[.)])\s+(.*)$/)
    if (bullet) { items.push(bullet[1]); continue }
    flush()
    if (line) blocks.push(<p key={blocks.length}>{inline(line)}</p>)
  }
  flush()
  return blocks
}

const sourceHref = (s: ChatSource) => `/api/kaynaklar/${encodeURIComponent(s.file)}${s.page ? `#page=${s.page}` : ''}`

function Sources({ sources, open }: { sources: ChatSource[]; open: boolean }) {
  if (!sources.length) return null
  return (
    <details className="sources" open={open}>
      <summary>Kaynaklar ({sources.length})</summary>
      <ol>
        {sources.map((s) => (
          <li key={s.n}>
            <span className="cite">{s.n}</span>
            <div>
              <a href={sourceHref(s)} target="_blank" rel="noreferrer">
                {s.title}{s.page ? `, sayfa ${s.page}` : ''}
              </a>
              <p className="excerpt">{s.excerpt}</p>
            </div>
          </li>
        ))}
      </ol>
    </details>
  )
}

/** Staj asistanı: staj belgeleri üzerinde soru-cevap (RAG). */
export default function AssistantPage() {
  const { user } = useAuth()
  const student = user?.role === 'student'
  const suggestions = student ? [...MY_SUGGESTIONS, ...SUGGESTIONS.slice(0, 4)] : SUGGESTIONS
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
      const r = await api<{ answer: string; sources: ChatSource[]; ai: boolean }>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ message, history }),
      })
      setMessages((ms) => [...ms, { role: 'assistant', content: r.answer, sources: r.sources, ai: r.ai }])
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
            Staj yönergesi, el kitabı, akademik takvim ve staj formlarına göre cevap verir. Her cevabın altında kaynağı
            görünür; kesin karar için staj komisyonuna danış.
          </p>
          {student && (
            <p className="muted small">
              Kendi stajlarınla ilgili sorular için başvurularının durumunu, tarihlerini, gün sayısını ve işyeri adını
              kullanır. T.C. kimlik no, telefon, adres, banka ve IBAN bilgilerin yapay zekâya gönderilmez.
            </p>
          )}
        </div>
        {messages.length > 0 && <button type="button" className="secondary" onClick={clear}>Yeni sohbet</button>}
      </div>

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
              {m.role === 'user' ? <p>{m.content}</p> : renderAnswer(m.content)}
              {m.sources && <Sources sources={m.sources} open={m.ai === false} />}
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
