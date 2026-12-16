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

/** Akademik takvim: Öğrenci İşleri Daire Başkanlığı'nın sayfasıyla aynı liste. */
export default function CalendarPage() {
  return (
    <div className="calendar">
      <h1>Akademik Takvim</h1>
      <p className="muted small">
        Kaynak: <a href="https://oidb.balikesir.edu.tr/akademik-takvim" target="_blank" rel="noreferrer">Öğrenci İşleri Daire Başkanlığı</a>
      </p>
      <ul className="card cal-links">
        {CALENDARS.map((c) => (
          <li key={c.year}>
            <a href={BASE + c.file} target="_blank" rel="noreferrer">{c.year} Eğitim-Öğretim Yılı Akademik Takvimi</a>
            {c.note && <span className="muted"> {c.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
