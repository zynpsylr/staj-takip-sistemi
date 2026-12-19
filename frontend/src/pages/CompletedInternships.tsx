import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api, download, fmtDate, type CompletedInternship } from '../api'

function receiptDate(value: string) {
  return new Date(value).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' })
}

// Tamamlanan her staj aşama çubuğundaki adla "Tamamlandı" görünür
const statusLabel = (_row: CompletedInternship) => 'Tamamlandı'

export default function CompletedInternships({ switcher }: { switcher?: ReactNode } = {}) {
  const [rows, setRows] = useState<CompletedInternship[] | null>(null)
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    let active = true
    api<CompletedInternship[]>('/api/review/completed')
      .then((data) => { if (active) setRows(data) })
      .catch(() => { if (active) setError('Tamamlanan stajlar yüklenemedi.') })
    return () => { active = false }
  }, [])

  async function exportExcel() {
    setDownloading(true)
    setError('')
    try {
      await download('/api/review/completed/excel', 'tamamlanan_stajlar.xlsx')
    } catch {
      setError('Excel indirilemedi. Tekrar deneyebilirsin.')
    } finally {
      setDownloading(false)
    }
  }


  return (
    <section className="completed-internships">
      <div className="list-tools commission-toolbar">
        {switcher && <div className="commission-switcher">{switcher}</div>}
        {rows && <span className="muted">{rows.length} staj kaydı</span>}
        <button type="button" onClick={exportExcel} disabled={!rows?.length || downloading}>
          {downloading ? 'Hazırlanıyor…' : 'Excel’i indir'}
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!rows && !error && <p role="status">Yükleniyor…</p>}
      {rows?.length === 0 && (
        <div className="card">
          <strong>Henüz tamamlanan staj yok.</strong>
          <p className="muted">Defter ve elden sicil teslimi kaydedilip staj onaylanınca burada görünür.</p>
        </div>
      )}
      {!!rows?.length && (
        <>
          <div className="report-list completed-table" tabIndex={0} role="region" aria-label="Tamamlanan staj listesi">
            <table className="list">
              <thead><tr>
                <th scope="col">Öğrenci</th><th scope="col">İşletme</th><th scope="col">Staj tarihleri</th>
                <th scope="col">Gün</th><th scope="col">Sicil teslimi</th><th scope="col">Durum</th>
              </tr></thead>
              <tbody>{rows.map((row) => (
                <tr key={row.id}>
                  <td><Link to={`/basvuru/${row.id}`}>{row.full_name}</Link><div className="muted small">{row.student_no} · {row.internship_no}. staj</div></td>
                  <td>{row.company_name}</td>
                  <td>{fmtDate(row.start_date)} – {fmtDate(row.end_date)}</td>
                  <td>{row.work_days}</td>
                  <td>{receiptDate(row.sicil_received_at)}</td>
                  <td>{statusLabel(row)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <ul className="completed-cards" aria-label="Tamamlanan stajlar">
            {rows.map((row) => <li className="card" key={row.id}>
              <div className="row-between">
                <Link to={`/basvuru/${row.id}`}>{row.full_name}</Link>
                <span className="muted small">{statusLabel(row)}</span>
              </div>
              <div className="muted small">{row.student_no} · {row.internship_no}. staj</div>
              <dl>
                <div><dt>İşletme</dt><dd>{row.company_name}</dd></div>
                <div><dt>Süre</dt><dd>{fmtDate(row.start_date)} – {fmtDate(row.end_date)} · {row.work_days} gün</dd></div>
                <div><dt>Sicil teslimi</dt><dd>{receiptDate(row.sicil_received_at)}</dd></div>
              </dl>
            </li>)}
          </ul>
        </>
      )}
    </section>
  )
}
