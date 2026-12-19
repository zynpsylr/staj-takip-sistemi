import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../App'
import { api, setToken } from '../api'

export function Login() {
  const { refresh } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [devLogin, setDevLogin] = useState(false)

  useEffect(() => {
    api<{ enabled: boolean }>('/api/auth/demo')
      .then((r) => setDevLogin(r.enabled))
      .catch(() => setDevLogin(false))
  }, [])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const body = new URLSearchParams({ username: String(form.get('email')), password: String(form.get('password')) })
    await signIn('/api/auth/login', { method: 'POST', body })
  }

  async function signIn(path: string, init: RequestInit) {
    setError('')
    const token = await api<{ access_token: string }>(path, init).catch((err: Error) => {
      setError(err.message || 'Giriş yapılamadı')
      return null
    })
    if (!token) return
    setToken(token.access_token)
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
      {devLogin && (
        <div className="demo">
          <div className="row">
            {([['student', 'Öğrenci'], ['commission', 'Hoca']] as const).map(([role, label]) => (
              <button key={role} type="button" className="secondary"
                onClick={() => signIn('/api/auth/dev-login', { method: 'POST', body: JSON.stringify({ role }) })}>
                {label}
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
