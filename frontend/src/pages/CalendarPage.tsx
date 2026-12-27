import { useEffect, useState } from 'react'
import { api } from '../api'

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

type Link = { year: string; url: string; note?: string }

/** Akademik takvim: Öğrenci İşleri Daire Başkanlığı'nın sayfasıyla aynı liste.
 * Sunucu sayfayı her gün okur; okuyamadıysa buradaki liste gösterilir. */
export default function CalendarPage() {
  const fallback: Link[] = CALENDARS.map((c) => ({ year: c.year, url: BASE + c.file, note: c.note }))
  const [links, setLinks] = useState<Link[]>(fallback)
  useEffect(() => {
    api<Link[]>('/api/calendar/links').then((live) => {
      if (!live.length) return
      const notes = Object.fromEntries(CALENDARS.map((c) => [BASE + c.file, c.note]))
      setLinks(live.map((l) => ({ ...l, note: notes[l.url] })))
    }).catch(() => undefined)
  }, [])
  return (
    <div className="calendar">
      <h1>Akademik Takvim</h1>
      <ul className="card cal-links">
        {links.map((c) => (
          <li key={c.year}>
            <a href={c.url} target="_blank" rel="noreferrer">{c.year} Eğitim-Öğretim Yılı Akademik Takvimi</a>
            {c.note && <span className="muted"> {c.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
