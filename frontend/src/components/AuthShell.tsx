import { Link, Outlet } from 'react-router-dom'
import { useAuth } from '../App'
import './AuthShell.css'

const PHASES = [
  ['Başvuru', 'Kabul formunu doldur, imzalat, yükle.'],
  ['Hoca onayı', 'Komisyon onaylar ya da düzeltme ister.'],
  ['Staj', 'Defterini her gün yaz.'],
  ['Hoca incelemesi', 'Defterini yükle, sicil fişini teslim et.'],
  ['Tamamlandı', 'Sonucu burada gör.'],
]

const Brand = () => (
  <div className="auth-brand">
    <img src="/baun-logo.png" alt="Balıkesir Üniversitesi logosu" width="64" height="64" />
    <div><strong>Staj Takip Sistemi</strong><span>Bilgisayar Mühendisliği</span></div>
  </div>
)

/** Giriş, kayıt ve şifre sayfalarının çerçevesi: solda logo ve staj aşamaları, sağda form. */
export default function AuthShell() {
  // Oturum açıkken (ör. doğrulama bağlantısı) yan menü zaten var; tanıtım bölümü gizlenir.
  const { user } = useAuth()
  return (
    <div className={user ? 'auth auth-plain' : 'auth'}>
      <section className="auth-side" aria-label="Staj süreci">
        <Brand />
        <div className="auth-process">
          <p className="auth-title">Stajının hangi aşamada olduğunu buradan takip et.</p>
          <ol>
            {PHASES.map(([name, text]) => <li key={name}><strong>{name}</strong><span>{text}</span></li>)}
          </ol>
        </div>
        <Link to="/bilgi" className="auth-info">Staj hakkında bilgi al</Link>
      </section>
      <div className="auth-form"><Outlet /></div>
    </div>
  )
}

/** Giriş yapmadan açılan bilgi sayfasının üst şeridi. */
export function PublicHeader() {
  return (
    <header className="public-head">
      <Brand />
      <Link to="/giris" className="button">Giriş yap</Link>
    </header>
  )
}
