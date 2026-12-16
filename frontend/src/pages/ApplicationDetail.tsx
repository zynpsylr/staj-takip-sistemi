import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../App'
import { api, getToken, type Application } from '../api'
import { AiNotice, DocumentViewer, History, StatusBadge, Stepper, Summary } from '../components/common'
import { PdfFrame } from '../components/OfficialForm'

export default function ApplicationDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const [app, setApp] = useState<Application | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const commission = user?.role === 'commission'

  useEffect(() => {
    api<Application>(`/api/applications/${id}`).then(setApp).catch((e) => setError(e.message))
  }, [id])

  async function act(path: string, body: object) {
    setError('')
    try {
      setApp(await api<Application>(`/api/review/applications/${id}/${path}`, { method: 'POST', body: JSON.stringify(body) }))
      setNote('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function uploadSigned(file: File) {
    const body = new FormData()
    body.set('file', file)
    const res = await fetch(`/api/review/applications/${id}/signed-document`, {
      method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body,
    })
    const data = await res.json()
    if (res.ok) setApp(data)
    else setError(data.detail)
  }

  if (!app) return <p>{error || 'Yükleniyor…'}</p>

  return (
    <div className="grid">
      <section>
        <div className="row-between">
          <h1>{app.full_name}: {app.company_name}</h1>
          <StatusBadge status={app.status} />
        </div>
        <Stepper status={app.status} />
        {commission && app.checks && <AiNotice checks={app.checks} />}
        {app.status === 'duzeltme_istendi' && (
          <div className="note">
            <strong>Komisyon notu:</strong> {app.commission_note}
            {!commission && <p><Link className="button" to={`/basvuru/${app.id}/adim`}>Düzelt ve yeniden gönder</Link></p>}
          </div>
        )}
        {app.status === 'taslak' && !commission && (
          <p className="info">Bu başvuru henüz gönderilmedi. <Link to={`/basvuru/${app.id}/adim`}>Tamamla ve gönder</Link></p>
        )}
        {app.status === 'imzali_belge_yuklendi' && !commission && (
          <p className="info">
            Komisyonun imzaladığı belge aşağıda. Staj başlangıcından 3 gün önce e-Devlet'ten 4A işe giriş
            bildirgeni kontrol et; SGK girişi yoksa staja başlama. Sigorta yapıldıktan sonra stajı OBS'ye gir.
          </p>
        )}

        <h2>Bilgiler</h2>
        <Summary app={app} />
        <h2>Belgeler</h2>
        <DocumentViewer
          docs={app.documents}
          extra={[
            { key: 'ek1-form', label: `${app.kind === 'yaz' ? 'EK-1' : 'EK-1A'} (sistemde doldurulan)`, render: () => <PdfFrame src={`/api/applications/${app.id}/forms/ek1`} title="EK-1" /> },
            ...(app.paid ? [{ key: 'ek2-form', label: 'EK-2 (sistemde doldurulan)', render: () => <PdfFrame src={`/api/applications/${app.id}/forms/ek2`} title="EK-2" /> }] : []),
          ]}
        />
      </section>

      <aside>
        {commission && app.status === 'hoca_incelemesinde' && (
          <div className="card">
            <h2>Karar</h2>
            <label>
              Öğrenciye not (düzeltme isterken zorunlu)
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} />
            </label>
            <div className="row">
              <button onClick={() => act('approve', { note: note || null })}>Onayla</button>
              <button className="secondary" onClick={() => act('request-revision', { note })}>Düzeltme iste</button>
            </div>
          </div>
        )}
        {commission && app.status === 'onaylandi' && (
          <div className="card">
            <p>Onaylandı. Ana sayfadan diğer onaylılarla birlikte staj bürosuna gönderebilirsin.</p>
            <button className="secondary" onClick={() => {
              const n = prompt('Onayı geri alıp düzeltme iste. Öğrenciye not:')
              if (n) act('request-revision', { note: n })
            }}>Onayı geri al</button>
          </div>
        )}
        {commission && app.status === 'buroya_gonderildi' && (
          <div className="card">
            <h2>İmzalı belge</h2>
            <p className="muted">İmzaladığın kabul formunu tarayıp yükle; öğrenci görür ve SGK hatırlatması alır.</p>
            <input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => e.target.files?.[0] && uploadSigned(e.target.files[0])} />
          </div>
        )}
        {error && <p className="error">{error}</p>}
        <h2>İşlem geçmişi</h2>
        <History app={app} />
      </aside>
    </div>
  )
}
