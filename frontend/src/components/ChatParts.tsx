import { Fragment, type ReactNode } from 'react'
import { QUESTION_LABELS, type ChatSource, type QuestionStatus } from '../api'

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

/** Öğrenciye gösterirken kaynak numaralarını ve (Stajlarım) işaretini metinden çıkarır. */
function stripCitations(text: string): string {
  return text
    .replace(/(?:\s*,?\s*(?:\[\d+(?:\s*,\s*\d+)*\]|[[(]Stajlarım[\])]))+/g, '')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
}

/** plain: atıf rozetleri olmadan, düz metin gibi göster (sohbet). Komisyon incelemesinde atıflar görünür. */
export function RichText({ text, plain = false }: { text: string; plain?: boolean }) {
  return <>{renderAnswer(plain ? stripCitations(text) : text)}</>
}

const sourceHref = (s: ChatSource) => `/api/kaynaklar/${encodeURIComponent(s.file)}${s.page ? `#page=${s.page}` : ''}`

/** Cevabın kaynakları. Komisyonun önceki cevaplarının dosyası yoktur, bağlantısız gösterilir. */
export function Sources({ sources, open }: { sources: ChatSource[]; open: boolean }) {
  if (!sources.length) return null
  return (
    <details className="sources" open={open}>
      <summary>Kaynaklar ({sources.length})</summary>
      <ol>
        {sources.map((s) => (
          <li key={s.n}>
            <span className="cite">{s.n}</span>
            <div>
              {s.file
                ? <a href={sourceHref(s)} target="_blank" rel="noreferrer">{s.title}{s.page ? `, sayfa ${s.page}` : ''}</a>
                : <strong className="faq-src">{s.title}</strong>}
              <p className="excerpt">{s.excerpt}</p>
            </div>
          </li>
        ))}
      </ol>
    </details>
  )
}

export function QuestionBadge({ status }: { status: QuestionStatus }) {
  return <span className={`badge q-${status}`}>{QUESTION_LABELS[status]}</span>
}
