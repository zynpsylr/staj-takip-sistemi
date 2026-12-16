import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../App'
import { api, fmtDate, type CalendarEntry } from '../api'

interface Item { kind: CalendarEntry['kind']; start: string; end: string; label: string }
interface Year {
  year: string
  terms: Item[]
  exams: Item[]
  holidays: Item[]
  summer: {
    earliest_start: string | null
    ends_before: string | null
    after_exam: string | null
    application: { start: string; end: string }
  }
  source: string
}

const KINDS: Record<CalendarEntry['kind'], string> = {
  tatil: 'Resmi tatil (sayılmaz)',
  arife: 'Arife (yarım gün)',
  sinav: 'Sınav / bütünleme (staj yapılamaz)',
  ders: 'Ders dönemi',
}

// Üniversitenin yayımladığı resmi akademik takvim PDF'leri (oidb.balikesir.edu.tr/akademik-takvim)
const PDFS: Record<string, string> = {
  '2025-2026': 'https://baunwebapi.balikesir.edu.tr/uploads/1756475840822.pdf',
  '2026-2027': 'https://baunwebapi.balikesir.edu.tr/uploads/1787731251412.pdf',
}

const range = (i: Item) => (i.start === i.end ? fmtDate(i.start) : `${fmtDate(i.start)} – ${fmtDate(i.end)}`)
const weekday = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { weekday: 'long' })

function currentYear(years: Year[]) {
  const t = new Date()
  const y0 = t.getMonth() >= 8 ? t.getFullYear() : t.getFullYear() - 1
  return years.find((y) => y.year.startsWith(String(y0)))?.year ?? years[years.length - 1]?.year
}

/** Resmi akademik takvim, staja etkisiyle birlikte. Komisyon ek kayıt girebilir. */
export default function CalendarPage() {
  const { user } = useAuth()
  const [years, setYears] = useState<Year[]>([])
  const [sel, setSel] = useState<string>()
  const [entries, setEntries] = useState<CalendarEntry[]>([])
  const [error, setError] = useState('')
  const hoca = user?.role === 'commission'

  const load = () => {
    api<Year[]>('/api/calendar/overview').then((ys) => {
      setYears(ys)
      setSel((s) => s ?? currentYear(ys))
    })
    if (hoca) api<CalendarEntry[]>('/api/calendar').then(setEntries)
  }
  useEffect(load, [hoca]) // eslint-disable-line react-hooks/exhaustive-deps

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    const form = e.currentTarget
    try {
      await api('/api/calendar', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))) })
      form.reset()
      load()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  async function remove(id: number) {
    if (!confirm('Kayıt silinsin mi?')) return
    await api(`/api/calendar/${id}`, { method: 'DELETE' })
    load()
  }

  const y = years.find((x) => x.year === sel)
  const nextYear = y ? Number(y.year.slice(0, 4)) + 1 : 0

  return (
    <div className="calendar">
      <div className="row-between">
        <h1>Akademik takvim</h1>
        <div className="tabs">
          {years.map((x) => (
            <button key={x.year} type="button" className={x.year === sel ? '' : 'secondary'} onClick={() => setSel(x.year)}>
              {x.year}
            </button>
          ))}
        </div>
      </div>
      <p className="muted">
        Balıkesir Üniversitesi Senatosu'nun onayladığı resmi akademik takvimden alınmıştır. Bitiş tarihi hesabı ve
        başvuru kontrolleri bu takvimi kullanır.{' '}
        <a href="https://oidb.balikesir.edu.tr/akademik-takvim" target="_blank" rel="noreferrer">Kaynak: ÖİDB akademik takvim</a>
        {y && PDFS[y.year] && <> · <a href={PDFS[y.year]} target="_blank" rel="noreferrer">{y.year} resmi takvim (PDF)</a></>}
      </p>

      {!y && <p>Yükleniyor…</p>}
      {y && (
        <>
          <section className="card staj-summary">
            <h2>{nextYear} yaz stajı</h2>
            <div className="facts">
              <div>
                <span className="small muted">Başvuru (formların bölüme teslimi)</span>
                <strong>{fmtDate(y.summer.application.start)} – {fmtDate(y.summer.application.end)}</strong>
                <span className="small">Staj başlangıcından en az 20 gün önce</span>
              </div>
              <div>
                <span className="small muted">Bütünleme sınavlarının bitişi</span>
                <strong>{y.summer.after_exam ? fmtDate(y.summer.after_exam) : '—'}</strong>
                <span className="small">Sınav günlerinde staj yapılamaz</span>
              </div>
              <div className="hl">
                <span className="small muted">En erken yaz stajı başlangıcı</span>
                <strong>{y.summer.earliest_start ? `${fmtDate(y.summer.earliest_start)} ${weekday(y.summer.earliest_start)}` : '—'}</strong>
                <span className="small">Bütünlemeden sonraki ilk iş günü</span>
              </div>
              <div>
                <span className="small muted">Staj bitmiş olmalı</span>
                <strong>{y.summer.ends_before ? `${fmtDate(y.summer.ends_before)} öncesi` : 'Güz dönemi başlamadan'}</strong>
                <span className="small">{y.summer.ends_before ? 'Güz yarıyılı derslerinin başlangıcı' : `${nextYear}-${nextYear + 1} takvimi henüz yayımlanmadı`}</span>
              </div>
            </div>
            <p className="small muted">
              Dönem içi staj: başvuru her ayın 10'una kadar; haftada en az 3 gün, devam zorunluluğu olan dersin olmadığı
              günlerde yapılır, sınav haftalarında yapılamaz. Resmi tatiller iş gününe sayılmaz, arife günleri yarım gündür.
            </p>
          </section>

          <div className="cal-cols">
            <section className="card">
              <h3>Yarıyıllar</h3>
              <ul className="cal-list">
                {y.terms.map((t) => <li key={t.start}><span>{t.label.replace(`${y.year} `, '')}</span><strong>{range(t)}</strong></li>)}
              </ul>
              <h3>Sınavlar <span className="small muted">(staj yapılamaz)</span></h3>
              <ul className="cal-list">
                {y.exams.map((t) => <li key={t.start}><span>{t.label.replace(`${y.year} `, '')}</span><strong>{range(t)}</strong></li>)}
              </ul>
            </section>
            <section className="card">
              <h3>Resmi tatiller <span className="small muted">(iş gününe sayılmaz)</span></h3>
              <ul className="cal-list">
                {y.holidays.map((t) => (
                  <li key={t.start + t.label} className={t.kind === 'arife' ? 'muted' : ''}>
                    <span>{t.label}{t.kind === 'arife' && ' (yarım gün)'}</span><strong>{range(t)}</strong>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}

      {hoca && (
        <details className="card">
          <summary><strong>Takvime elle kayıt ekle / sil</strong> <span className="small muted">(ör. ek tatil kararı)</span></summary>
          <form className="row" onSubmit={add}>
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
        </details>
      )}
    </div>
  )
}
