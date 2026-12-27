import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../App'
import { api, setToken } from '../api'

/** Gönderim sürerken ikinci tıklamayı yok sayar; `busy` düğmeyi kapatmak içindir. */
function useBusy() {
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  async function run(work: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      await work()
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { busy, run }
}

export function Login() {
  const { busy, run } = useBusy()
  const { refresh } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [unverified, setUnverified] = useState('')
  const [devLogin, setDevLogin] = useState(false)
  const [publicDemo, setPublicDemo] = useState(false)
  const [demoMail, setDemoMail] = useState(false)

  useEffect(() => {
    api<{ enabled: boolean; public?: boolean; mail?: boolean }>('/api/auth/demo')
      .then((r) => { setDevLogin(r.enabled); setPublicDemo(!!r.public); setDemoMail(!!r.mail) })
      .catch(() => setDevLogin(false))
  }, [])

  async function submit(formElement: HTMLFormElement) {
    const form = new FormData(formElement)
    const email = String(form.get('email'))
    const body = new URLSearchParams({ username: email, password: String(form.get('password')) })
    await signIn('/api/auth/login', { method: 'POST', body }, email)
  }

  async function signIn(path: string, init: RequestInit, email = '') {
    setError('')
    setUnverified('')
    const token = await api<{ access_token: string }>(path, init).catch((err: Error & { status?: number }) => {
      setError(err.message || 'Giriş yapılamadı')
      if (err.status === 403) setUnverified(email)
      return null
    })
    if (!token) return
    setToken(token.access_token)
    await refresh()
    navigate('/')
  }

  return (
    <form className="card narrow" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; run(() => submit(form)) }}>
      <div className="brand login-brand">Staj Takip Sistemi</div>
      <h1>Giriş</h1>
      <label>Okul e-postası<input name="email" type="email" required autoComplete="username" /></label>
      <label>Şifre<input name="password" type="password" required autoComplete="current-password" /></label>
      {error && <p className="error">{error}</p>}
      {unverified && <ResendVerification email={unverified} />}
      <button type="submit" disabled={busy}>{busy ? 'Giriş yapılıyor…' : 'Giriş yap'}</button>
      <p className="muted row-between">
        <span>Hesabın yok mu? <Link to="/kayit">Kayıt ol</Link></span>
        <Link to="/sifremi-unuttum">Şifremi unuttum</Link>
      </p>
      {devLogin && (
        <div className="demo">
          <p className="muted small">{publicDemo
            ? `Demo girişi: Hazır hesaplarla girebilir ya da ${demoMail
              ? 'öğrenci numaralı okul e-postanızla kayıt olabilirsiniz; doğrulama ve şifre yenileme e-postaları okul adresinize gerçekten gönderilir.'
              : 'kayıt olabilirsiniz; demoda e-posta gönderilmez, doğrulama bağlantısı ekranda gösterilir.'} Başvurulara gerçek bilgi girmeyin. Yeni kayıtlar site uykuya geçince silinir.`
            : 'Demo girişi: Kayıt ve e-posta doğrulaması çalışıyor. İncelemeyi kolaylaştırmak için hazır hesaplarla da girebilirsiniz.'}</p>
          <div className="row">
            {([['student', 'Öğrenci'], ['commission', 'Hoca']] as const).map(([role, label]) => (
              <button key={role} type="button" className="secondary" disabled={busy}
                onClick={() => run(() => signIn('/api/auth/dev-login', { method: 'POST', body: JSON.stringify({ role }) }))}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="muted small login-note">Ders projesidir, Balıkesir Üniversitesi'nin resmî sitesi değildir.</p>
    </form>
  )
}

export function Register() {
  const { busy, run } = useBusy()
  const [message, setMessage] = useState('')
  const [verifyUrl, setVerifyUrl] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')

  async function submit(formElement: HTMLFormElement) {
    setError('')
    const f = new FormData(formElement)
    try {
      const r = await api<{ message: string; verify_url?: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: f.get('email'),
          password: f.get('password'),
          full_name: f.get('full_name'),
        }),
      })
      setEmail(String(f.get('email')))
      setVerifyUrl(r.verify_url ?? '')
      setMessage(r.message)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  if (message) return (
    <div className="card narrow">
      <h1>Kayıt alındı</h1>
      <p>{message}</p>
      {verifyUrl ? <p><a href={verifyUrl}>Hesabımı doğrula</a></p> : <ResendVerification email={email} />}
      <Link to="/giris">Giriş sayfasına git</Link>
    </div>
  )

  return (
    <form className="card narrow" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; run(() => submit(form)) }}>
      <h1>Kayıt ol</h1>
      <label>Ad soyad<input name="full_name" required /></label>
      <label>Okul e-postası<input name="email" type="email" required placeholder="202313709074@ogr.balikesir.edu.tr" /></label>
      <label>Şifre (en az 8 karakter)<input name="password" type="password" minLength={8} required /></label>
      {error && <p className="error">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kayıt ol'}</button>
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

function ResendVerification({ email }: { email: string }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  async function resend() {
    setBusy(true)
    try {
      const r = await api<{ message: string }>('/api/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email }),
      })
      setText(r.message)
    } catch (err) {
      setText((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <p className="row">
      <button type="button" className="secondary" disabled={busy} onClick={resend}>Doğrulama mailini tekrar gönder</button>
      {text && <span className="muted small">{text}</span>}
    </p>
  )
}

export function ForgotPassword() {
  const { busy, run } = useBusy()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function submit(formElement: HTMLFormElement) {
    setError('')
    const f = new FormData(formElement)
    try {
      const r = await api<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: f.get('email') }),
      })
      setMessage(r.message)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  if (message) return (
    <div className="card narrow">
      <h1>Şifremi unuttum</h1>
      <p>{message}</p>
      <Link to="/giris">Giriş sayfasına git</Link>
    </div>
  )

  return (
    <form className="card narrow" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; run(() => submit(form)) }}>
      <h1>Şifremi unuttum</h1>
      <label>Okul e-postası<input name="email" type="email" required autoComplete="username" /></label>
      {error && <p className="error">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Gönderiliyor…' : 'Şifre yenileme bağlantısı gönder'}</button>
      <p className="muted"><Link to="/giris">Giriş sayfasına dön</Link></p>
    </form>
  )
}

export function ResetPassword() {
  const { busy, run } = useBusy()
  const [params] = useSearchParams()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function submit(formElement: HTMLFormElement) {
    setError('')
    const f = new FormData(formElement)
    if (f.get('password') !== f.get('password2')) {
      setError('Şifreler aynı değil')
      return
    }
    try {
      const r = await api<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: params.get('token') ?? '', password: f.get('password') }),
      })
      setMessage(r.message)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  if (message) return (
    <div className="card narrow">
      <h1>Yeni şifre</h1>
      <p>{message}</p>
      <Link to="/giris">Giriş sayfasına git</Link>
    </div>
  )

  return (
    <form className="card narrow" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; run(() => submit(form)) }}>
      <h1>Yeni şifre</h1>
      <label>Yeni şifre (en az 8 karakter)<input name="password" type="password" minLength={8} required autoComplete="new-password" /></label>
      <label>Yeni şifre (tekrar)<input name="password2" type="password" minLength={8} required autoComplete="new-password" /></label>
      {error && <p className="error">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Şifreyi değiştir'}</button>
    </form>
  )
}
