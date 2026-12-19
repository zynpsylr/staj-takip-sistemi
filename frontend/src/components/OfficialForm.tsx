import { useEffect, useState } from 'react'
import { getToken } from '../api'

/** Yetki başlığıyla PDF'i alıp sayfa içinde gösterir. `version` değişince yeniden yükler. */
export function PdfFrame({ src, version = 0, title }: { src: string; version?: number; title: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    let obj = ''
    setErr('')
    fetch(src, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => {
        obj = URL.createObjectURL(b)
        setUrl(obj)
      })
      .catch(() => setErr('Form yüklenemedi'))
    return () => {
      if (obj) URL.revokeObjectURL(obj)
    }
  }, [src, version])

  if (err) return <p className="error">{err}</p>
  if (!url) return <p className="muted">Form hazırlanıyor…</p>
  return <iframe className="pdf-frame" src={`${url}#view=FitH&navpanes=0`} title={title} />
}
