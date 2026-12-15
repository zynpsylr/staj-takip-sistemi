import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../App'
import { api, setToken } from '../api'

export function Login() {
  const { refresh } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [demo, setDemo] = useState<{ label: string; email: string; password: string }[]>([])

  useEffect(() => {
    api<{ enabled: boolean; accounts: { label: string; email: string; password: string }[] }>('/api/auth/demo')
      .then((r) => setDemo(r.accounts))
      .catch(() => setDemo([]))
  }, [])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    await signIn(String(form.get('email')), String(form.get('password')))
  }

  async function signIn(email: string, password: string) {
    setError('')
    const body = new URLSearchParams({ username: email, password })
    const res = await fetch('/api/auth/login', { method: 'POST', body })
    const data = await res.json()
    if (!res.ok) return setError(data.detail ?? 'Giriş yapılamadı')
    setToken(data.access_token)
    await refresh()
    navigate('/')
  }

  return (
    <form className="card narrow" onSubmit={submit}>
      <h1>Giriş</h1>
      <label>Okul e-postası<input name="email" type="email" required autoComplete="username" /></label>
      <label>Şifre<input name="password" type="password" required autoComplete="current-password" /></label>
      {error && <p className="error">{error}</p>}
      <button type="submit">Giriş yap</button>
      <p className="muted">Hesabın yok mu? <Link to="/kayit">Kayıt ol</Link></p>
      {demo.length > 0 && (
        <div className="demo">
          <p className="muted small">Deneme için tek tıkla giriş:</p>
          <div className="row">
            {demo.map((a) => (
              <button key={a.email} type="button" className="secondary" onClick={() => signIn(a.email, a.password)}>
                {a.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </form>
  )
}

export function Register() {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    const f = new FormData(e.currentTarget)
    try {
      const r = await api<{ message: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: f.get('email'),
          password: f.get('password'),
          full_name: f.get('full_name'),
          student_no: f.get('student_no') || null,
        }),
      })
      setMessage(r.message)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  if (message) return <div className="card narrow"><h1>Kayıt alındı</h1><p>{message}</p></div>

  return (
    <form className="card narrow" onSubmit={submit}>
      <h1>Kayıt ol</h1>
      <p className="muted">Öğrenciler @ogr.balikesir.edu.tr uzantılı okul e-postasıyla kayıt olur.</p>
      <label>Ad soyad<input name="full_name" required /></label>
      <label>Okul e-postası<input name="email" type="email" required /></label>
      <label>Öğrenci numarası<input name="student_no" /></label>
      <label>Şifre (en az 8 karakter)<input name="password" type="password" minLength={8} required /></label>
      {error && <p className="error">{error}</p>}
      <button type="submit">Kayıt ol</button>
      <p className="muted">Zaten hesabın var mı? <Link to="/giris">Giriş yap</Link></p>
    </form>
  )
}

export function Verify() {
  const [params] = useSearchParams()
  const [text, setText] = useState('Doğrulanıyor…')
  const done = useRef(false)

  useEffect(() => {
    if (done.current) return
    done.current = true
    api<{ message: string }>(`/api/auth/verify?token=${encodeURIComponent(params.get('token') ?? '')}`, {
      method: 'POST',
    })
      .then((r) => setText(r.message))
      .catch((e) => setText(e.message))
  }, [params])

  return (
    <div className="card narrow">
      <h1>E-posta doğrulama</h1>
      <p>{text}</p>
      <Link to="/giris">Giriş sayfasına git</Link>
    </div>
  )
}
