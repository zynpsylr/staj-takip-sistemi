import { useEffect, useState, type FormEvent } from 'react'
import { api, fmtDate, type CalendarEntry } from '../api'

const KINDS: Record<CalendarEntry['kind'], string> = {
  tatil: 'Resmi tatil (sayılmaz)',
  arife: 'Arife (yarım gün)',
  sinav: 'Sınav / bütünleme (staj yapılamaz)',
  ders: 'Ders dönemi',
}

export default function CalendarPage() {
  const [entries, setEntries] = useState<CalendarEntry[]>([])
  const [error, setError] = useState('')
  const load = () => api<CalendarEntry[]>('/api/calendar').then(setEntries)
  useEffect(() => { load() }, [])

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    const f = new FormData(e.currentTarget)
    try {
      await api('/api/calendar', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) })
      e.currentTarget.reset()
      load()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  async function remove(id: number) {
    await api(`/api/calendar/${id}`, { method: 'DELETE' })
    load()
  }

  return (
    <div>
      <h1>Akademik takvim</h1>
      <p className="muted">
        Bitiş tarihi hesabı ve ön kontroller bu tabloyu kullanır. 1 Ocak, 23 Nisan, 1 Mayıs, 19 Mayıs, 15 Temmuz,
        30 Ağustos ve 29 Ekim her yıl otomatik eklenir; dini bayramları ve sınav dönemlerini her yıl buradan gir.
      </p>
      <form className="row card" onSubmit={add}>
        <select name="kind" required>
          {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input name="start" type="date" required />
        <input name="end" type="date" required />
        <input name="label" placeholder="Açıklama" required />
        <button type="submit">Ekle</button>
      </form>
      {error && <p className="error">{error}</p>}
      <table className="list">
        <thead><tr><th>Tür</th><th>Başlangıç</th><th>Bitiş</th><th>Açıklama</th><th /></tr></thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>{KINDS[e.kind]}</td><td>{fmtDate(e.start)}</td><td>{fmtDate(e.end)}</td><td>{e.label}</td>
              <td><button className="link" onClick={() => remove(e.id)}>Sil</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
