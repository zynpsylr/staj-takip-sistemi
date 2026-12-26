import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../api'

type Settings = { staj_burosu_email: string }

/** Hocanın siteden değiştirebildiği ayarlar. */
export default function SettingsPage() {
  const [email, setEmail] = useState('')
  const [saved, setSaved] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<Settings>('/api/review/settings')
      .then((s) => { setEmail(s.staj_burosu_email); setSaved(s.staj_burosu_email) })
      .catch((e: Error) => setError(e.message))
  }, [])

  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const s = await api<Settings>('/api/review/settings', { method: 'PUT', body: JSON.stringify({ staj_burosu_email: email.trim() }) })
      setEmail(s.staj_burosu_email)
      setSaved(s.staj_burosu_email)
      setMessage('Kaydedildi.')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings-page">
      <div className="page-head"><h1>Ayarlar</h1></div>
      <form className="card settings-card" onSubmit={save}>
        <label>
          Staj bürosu e-postası
          <input type="email" required value={email} onChange={(e) => { setEmail(e.target.value); setMessage('') }} />
        </label>
        <div className="row">
          <button type="submit" disabled={busy || !email.trim() || email.trim() === saved}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
          {message && <span className="ok small" role="status">{message}</span>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </div>
  )
}
