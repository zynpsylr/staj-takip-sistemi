import { ViewSwitch } from '../components/ViewSwitch'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, fmtDate, type Application } from '../api'
import { DEFTER_OPEN, DefterFileLink, DefterSamples, DefterUpload } from '../components/DefterUpload'
import './DefterPage.css'
import { appTitle } from '../components/common'

const DONE: Application['status'][] = ['staj_onaylandi', 'aktarildi']

export default function DefterPage() {
  const [params, setParams] = useSearchParams()
  const history = params.get('sekme') === 'gecmis'
  const [apps, setApps] = useState<Application[] | null>(null)
  const [error, setError] = useState(false)
  const load = () => {
    setError(false)
    void api<Application[]>('/api/applications').then(setApps).catch(() => setError(true))
  }
  useEffect(load, [])

  const current = apps?.filter((a) => DEFTER_OPEN.includes(a.status) || a.status === 'defter_incelemede')
  const past = apps?.filter((a) => DONE.includes(a.status))
  const records = history ? past : current
  const update = (next: Application) => setApps((list) => list?.map((a) => a.id === next.id ? next : a) ?? null)

  return (
    <div className="defter-page">
      <div className="page-head defter-page-head">
        <h1>Staj Defteri</h1>
        <ViewSwitch label="Staj defteri görünümü" options={[{ label: 'Defter işlemleri', active: !history, onSelect: () => setParams({}) }, { label: 'Geçmiş', active: history, onSelect: () => setParams({ sekme: 'gecmis' }) }]} />
      </div>
      {error ? <p className="error" role="alert">Staj defterleri yüklenemedi. <button type="button" className="link small" onClick={load}>Tekrar dene</button></p>
        : !records ? <p className="muted" role="status">Yükleniyor…</p>
        : !records.length ? (
          <div className="empty-state defter-empty">
            <h2>{history ? 'Henüz tamamlanmış staj yok' : 'Şu anda defter işlemi bekleyen stajın yok'}</h2>
            {!history && !!past?.length ? <Link to="?sekme=gecmis">Geçmiş stajları gör</Link> : <Link to="/">Stajlarıma dön</Link>}
          </div>
        ) : records.map((a) => {
          const doc = a.documents.find((d) => d.kind === 'defter' && d.active)
          const editable = DEFTER_OPEN.includes(a.status)
          const status = history ? 'Onaylandı' : a.status === 'defter_incelemede' ? 'İncelemede'
            : a.status === 'defter_duzeltme_istendi' ? 'Düzeltme istendi' : doc ? 'Gönderim bekliyor' : 'PDF bekleniyor'
          return (
            <section className="card defter-entry" key={a.id}>
              <div className="defter-entry-head">
                <div>
                  <h2>{appTitle(a, 'Staj')}</h2>
                  <p className="muted small">{a.kind === 'yaz' ? 'Yaz stajı' : 'Dönem içi staj'} · {fmtDate(a.start_date)} – {fmtDate(a.end_date)}</p>
                </div>
                <span className={'badge ' + (history ? 'badge-staj_onaylandi' : a.status === 'defter_duzeltme_istendi' ? 'badge-defter_duzeltme_istendi' : 'badge-defter_incelemede')}>{status}</span>
              </div>
              {editable ? <DefterUpload app={a} onChange={update} embedded /> : (
                <div className="defter-file-row">
                  {doc ? <DefterFileLink doc={doc} /> : <span className="muted">Defter dosyası kaydı yok.</span>}
                  <Link to={'/basvuru/' + a.id}>Başvuru ayrıntısı</Link>
                </div>
              )}
              <p className="defter-receipt small muted">Sicil fişi: {a.sicil_received_at
                ? <span className="ok">{fmtDate(a.sicil_received_at)} tarihinde elden teslim alındı</span>
                : 'elden teslim kaydı yok'}</p>
            </section>
          )
        })}
      {!history && <footer className="defter-help">
        <section className="card defter-templates" aria-labelledby="defter-templates-title">
          <h2 id="defter-templates-title">Defter şablonları</h2>
          <DefterSamples />
        </section>
      </footer>}
    </div>
  )
}
