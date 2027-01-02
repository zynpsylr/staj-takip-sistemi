import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { api, getToken, setToken, type User } from './api'
import ApplicationDetail from './pages/ApplicationDetail'
import ApplicationWizard from './pages/ApplicationWizard'
import InfoPage from './pages/InfoPage'
import AssistantPage from './pages/AssistantPage'
import QuestionsPage from './pages/QuestionsPage'
import CalendarPage from './pages/CalendarPage'
import CommissionHome from './pages/CommissionHome'
import InternshipBureau from './pages/InternshipBureau'
import { ForgotPassword, Login, Register, ResetPassword, Verify } from './pages/Auth'
import StudentHome from './pages/StudentHome'
import AuthShell, { PublicHeader } from './components/AuthShell'
import { NotificationBell, UserFoot } from './components/Topbar'

interface AuthState {
  user: User | null
  refresh: () => Promise<void>
  logout: () => void
}

const ICONS = {
  home: 'M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z',
  plus: 'M12 5v14M5 12h14',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
  mail: 'M3 5h18v14H3z M3 6l9 7 9-7',
  calendar: 'M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  book: 'M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12M9 8h6',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12zM8.5 12h.01M12 12h.01M15.5 12h.01',
  question: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01',
}
const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
)

// Her sayfada görünür: MAIL_REDIRECT_TO doluyken test modu
function MailTestBadge() {
  const [mode, setMode] = useState('')
  useEffect(() => {
    api<{ mode: string }>('/api/auth/mail-mode')
      .then((r) => setMode(r.mode))
      .catch(() => setMode(''))
  }, [])
  if (mode !== 'test') return null
  return <div className="mail-test" role="status">Test modu: tüm e-postalar test adresine gidiyor</div>
}

const AuthContext = createContext<AuthState>({ user: null, refresh: async () => {}, logout: () => {} })
export const useAuth = () => useContext(AuthContext)

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null)
      return
    }
    try {
      setUser(await api<User>('/api/auth/me'))
    } catch {
      setUser(null)
    }
  }, [])

  useEffect(() => {
    refresh().finally(() => setLoading(false))
  }, [refresh])

  const logout = () => {
    setToken(null)
    setUser(null)
    navigate('/giris')
  }

  if (loading) return <p className="center">Yükleniyor…</p>

  return (
    <AuthContext.Provider value={{ user, refresh, logout }}>
      <Routes>
        <Route
          path="*"
          element={
            <div className={user ? 'shell' : ''}>
              {user && (
                <aside className="sidebar">
                  <div className="brand-row">
                    <Link to="/" className="brand"><img src="/baun-logo.png" alt="" width="28" height="28" />Staj Takip Sistemi</Link>
                    <NotificationBell />
                  </div>
                  <nav>
                    {user.role === 'commission' ? (
                      <>
                        <NavLink to="/" end><Icon d={ICONS.list} />Başvurular</NavLink>
                        <NavLink to="/staj-burosu"><Icon d={ICONS.mail} />Staj Bürosu</NavLink>
                        <NavLink to="/sorular"><Icon d={ICONS.question} />Öğrenci soruları</NavLink>
                        <NavLink to="/takvim"><Icon d={ICONS.calendar} />Akademik takvim</NavLink>
                        <NavLink to="/asistan"><Icon d={ICONS.chat} />Staj asistanı</NavLink>
                      </>
                    ) : (
                      <>
                        <NavLink to="/" end><Icon d={ICONS.home} />Stajlarım</NavLink>
                        <NavLink to="/basvuru/yeni"><Icon d={ICONS.plus} />Yeni başvuru</NavLink>
                        <NavLink to="/bilgi"><Icon d={ICONS.info} />Staj hakkında</NavLink>
                        <NavLink to="/takvim"><Icon d={ICONS.calendar} />Akademik takvim</NavLink>
                        <NavLink to="/asistan"><Icon d={ICONS.chat} />Staj asistanı</NavLink>
                      </>
                    )}
                  </nav>
                  <UserFoot />
                </aside>
              )}
              <main>
                <Routes>
                  <Route element={<AuthShell />}>
                    <Route path="/giris" element={<Login />} />
                    <Route path="/kayit" element={<Register />} />
                    <Route path="/dogrula" element={<Verify />} />
                    <Route path="/sifremi-unuttum" element={<ForgotPassword />} />
                    <Route path="/sifre-yenile" element={<ResetPassword />} />
                  </Route>
                  {!user && <Route path="/bilgi" element={<><PublicHeader /><InfoPage /></>} />}
                  {!user && <Route path="*" element={<Navigate to="/giris" replace />} />}
                  {user?.role === 'student' && (
                    <>
                      <Route path="/bilgi" element={<InfoPage />} />
                      <Route path="/takvim" element={<CalendarPage />} />
                      <Route path="/asistan" element={<AssistantPage />} />
                      <Route path="/" element={<StudentHome />} />
                      <Route path="/staj-defteri" element={<Navigate to="/" replace />} />
                      <Route path="/basvuru/yeni" element={<ApplicationWizard />} />
                      <Route path="/basvuru/:id/adim" element={<ApplicationWizard />} />
                      <Route path="/basvuru/:id" element={<ApplicationDetail />} />
                    </>
                  )}
                  {user?.role === 'commission' && (
                    <>
                      <Route path="/" element={<CommissionHome />} />
                      <Route path="/staj-burosu" element={<InternshipBureau />} />
                      <Route path="/tamamlananlar" element={<Navigate to="/?sekme=tamamlananlar" replace />} />
                      <Route path="/basvuru/:id" element={<ApplicationDetail />} />
                      <Route path="/takvim" element={<CalendarPage />} />
                      <Route path="/asistan" element={<AssistantPage />} />
                      <Route path="/sorular" element={<QuestionsPage />} />
                    </>
                  )}
                  {user && <Route path="*" element={<Navigate to="/" replace />} />}
                </Routes>
              </main>
              <MailTestBadge />
            </div>
          }
        />
      </Routes>
    </AuthContext.Provider>
  )
}
