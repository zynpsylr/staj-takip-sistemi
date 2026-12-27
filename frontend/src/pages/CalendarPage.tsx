import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../App'
import { api, fmtDate, type CalendarEntry } from '../api'

const BASE = 'https://baunwebapi.balikesir.edu.tr/uploads/'

// oidb.balikesir.edu.tr/akademik-takvim sayfasındaki liste, sırası ve yazımıyla aynı
const CALENDARS: { year: string; file: string; note?: string }[] = [
  { year: '2026-2027', file: '1787731251412.pdf' },
  { year: '2025-2026', file: '1756475840822.pdf', note: '(29.08.2025 Tarihli Senato Kararı İle Güncellenmiştir.)' },
  { year: '2024-2025', file: '1744973016509.pdf', note: '(16.04.2025 Tarihli Senato Kararı İle Güncellenmiştir.)' },
  { year: '2023-2024', file: '1741248730232.pdf' },
  { year: '2022-2023', file: '1741248740340.pdf' },
  { year: '2021-2022', file: '1735281972331.pdf' },
  { year: '2020-2021', file: '1735284333969.pdf' },
  { year: '2019-2020', file: '1735284921309.pdf' },
  { year: '2018-2019', file: '1735284349036.pdf' },
  { year: '2017-2018', file: '1735284357256.pdf' },
  { year: '2016-2017', file: '1735284365034.pdf' },
  { year: '2015-2016', file: '1735284373142.pdf' },
]

type CalendarLink = { year: string; url: string }
type Kind = CalendarEntry['kind']

const KINDS: [Kind, string][] = [['sinav', 'Sınav'], ['tatil', 'Resmî tatil'], ['arife', 'Arife'], ['ders', 'Dönem']]
const KIND_LABEL = Object.fromEntries(KINDS) as Record<Kind, string>

/** Öğretim yılı Eylül'de başlar: 2026-10-01 -> "2026-2027". */
const yearOf = (iso: string) => {
  const [y, m] = iso.split('-').map(Number)
  const start = m >= 9 ? y : y - 1
  return `${start}-${start + 1}`
}

/** Akademik takvim: Öğrenci İşleri Daire Başkanlığı'nın sayfasıyla aynı liste; hoca yeni yılı ekler. */
export default function CalendarPage() {
  const { user } = useAuth()
  const commission = user?.role === 'commission'
  const [links, setLinks] = useState<CalendarLink[]>([])
  const load = useCallback(() => api<CalendarLink[]>('/api/calendar/links').then(setLinks).catch(() => undefined), [])
  useEffect(() => { void load() }, [load])
  const known = new Set(links.map((l) => l.year))

  return (
    <div className="calendar">
      <h1>Akademik Takvim</h1>
      <ul className="card cal-links">
        {links.map((l) => (
          <li key={'db' + l.year} className="cal-link-row">
            <a href={l.url} target="_blank" rel="noreferrer">{l.year} Eğitim-Öğretim Yılı Akademik Takvimi</a>
            {commission && <RemoveLink year={l.year} onDone={setLinks} />}
          </li>
        ))}
        {CALENDARS.filter((c) => !known.has(c.year)).map((c) => (
          <li key={c.year}>
            <a href={BASE + c.file} target="_blank" rel="noreferrer">{c.year} Eğitim-Öğretim Yılı Akademik Takvimi</a>
            {c.note && <span className="muted"> {c.note}</span>}
          </li>
        ))}
      </ul>
      {commission && <AddLink onDone={setLinks} />}
      {commission && <CalendarDates />}
    </div>
  )
}

function RemoveLink({ year, onDone }: { year: string; onDone: (l: CalendarLink[]) => void }) {
  const [busy, setBusy] = useState(false)
  async function remove() {
    setBusy(true)
    try {
      await api('/api/calendar/links/' + year, { method: 'DELETE' })
      onDone(await api<CalendarLink[]>('/api/calendar/links'))
    } finally { setBusy(false) }
  }
  return <button type="button" className="link small" disabled={busy} onClick={remove}>Kaldır</button>
}

function AddLink({ onDone }: { onDone: (l: CalendarLink[]) => void }) {
  const [year, setYear] = useState('')
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function add(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onDone(await api<CalendarLink[]>('/api/calendar/links', { method: 'POST', body: JSON.stringify({ year: year.trim(), url: url.trim() }) }))
      setYear('')
      setUrl('')
    } catch {
      setError('Yılı 2027-2028 biçiminde, bağlantıyı https:// ile yaz.')
    } finally { setBusy(false) }
  }
  return (
    <form className="card cal-form" onSubmit={add}>
      <h2>Yeni yılın takvimi</h2>
      <div className="cal-form-row">
        <label>Öğretim yılı<input required placeholder="2027-2028" pattern="\d{4}-\d{4}" value={year} onChange={(e) => setYear(e.target.value)} /></label>
        <label className="grow">PDF bağlantısı<input required type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} /></label>
        <button type="submit" disabled={busy}>Ekle</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}

const EMPTY = { kind: 'sinav' as Kind, label: '', start: '', end: '' }

/** Tarih hesabının ve staj asistanının kullandığı sınav, tatil ve dönem tarihleri. */
function CalendarDates() {
  const [entries, setEntries] = useState<CalendarEntry[] | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => api<CalendarEntry[]>('/api/calendar').then(setEntries).catch((e: Error) => setError(e.message)), [])
  useEffect(() => { void load() }, [load])

  async function add(e: FormEvent) {
    e.preventDefault()
    if (form.end < form.start) { setError('Bitiş başlangıçtan önce olamaz.'); return }
    setBusy(true)
    setError('')
    try {
      await api('/api/calendar', { method: 'POST', body: JSON.stringify({ ...form, label: form.label.trim() }) })
      setForm({ ...EMPTY, kind: form.kind })
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally { setBusy(false) }
  }

  async function remove(id: number) {
    setError('')
    try {
      await api('/api/calendar/' + id, { method: 'DELETE' })
      await load()
    } catch (err) { setError((err as Error).message) }
  }

  const years = new Map<string, CalendarEntry[]>()
  for (const e of entries ?? []) years.set(yearOf(e.start), [...(years.get(yearOf(e.start)) ?? []), e])
  const ordered = [...years.entries()].sort((a, b) => b[0].localeCompare(a[0]))

  return (
    <section className="card cal-dates">
      <h2>Tarihler</h2>
      <form className="cal-form-row" onSubmit={add}>
        <label>Tür
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Kind })}>
            {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="grow">Ad<input required maxLength={200} placeholder="2027-2028 Güz yarıyıl sonu sınavları" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
        <label>Başlangıç<input required type="date" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value, end: form.end || e.target.value })} /></label>
        <label>Bitiş<input required type="date" min={form.start || undefined} value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
        <button type="submit" disabled={busy}>Ekle</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {!entries && !error && <p className="muted" role="status">Yükleniyor…</p>}
      {ordered.map(([year, rows]) => (
        <div key={year} className="cal-year">
          <h3>{year}</h3>
          <ul>
            {rows.map((r) => (
              <li key={r.id}>
                <span className="cal-when">{fmtDate(r.start)}{r.end !== r.start && ' – ' + fmtDate(r.end)}</span>
                <span className="cal-label">{r.label}</span>
                <span className={'pill cal-kind-' + r.kind}>{KIND_LABEL[r.kind]}</span>
                <button type="button" className="link small" aria-label={r.label + ' kaydını sil'} onClick={() => void remove(r.id)}>Sil</button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
