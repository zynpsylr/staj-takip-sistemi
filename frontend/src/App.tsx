import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { api, getToken, setToken, type User } from './api'
import ApplicationDetail from './pages/ApplicationDetail'
import ApplicationWizard from './pages/ApplicationWizard'
import Ek1Print from './pages/Ek1Print'
import Ek2Print from './pages/Ek2Print'
import InfoPage from './pages/InfoPage'
import CalendarPage from './pages/CalendarPage'
import CommissionHome from './pages/CommissionHome'
import { Login, Register, Verify } from './pages/Auth'
import StudentHome from './pages/StudentHome'

interface AuthState {
  user: User | null
  refresh: () => Promise<void>
  logout: () => void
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
        {/* Yazdırma sayfası menüsüz açılır */}
        {user?.role === 'student' && <Route path="/yazdir/ek1/:id" element={<Ek1Print />} />}
        {user?.role === 'student' && <Route path="/yazdir/ek2/:id" element={<Ek2Print />} />}
        <Route
          path="*"
          element={
            <div className={user ? 'shell' : ''}>
              {user && (
                <aside className="sidebar">
                  <Link to="/" className="brand">Staj Takip Sistemi</Link>
                  <nav>
                    {user.role === 'commission' ? (
                      <>
                        <NavLink to="/" end>Başvurular</NavLink>
                        <NavLink to="/takvim">Akademik takvim</NavLink>
                      </>
                    ) : (
                      <>
                        <NavLink to="/" end>Stajlarım</NavLink>
                        <NavLink to="/basvuru/yeni">Yeni başvuru</NavLink>
                        <NavLink to="/bilgi">Staj hakkında</NavLink>
                      </>
                    )}
                  </nav>
                  <div className="sidebar-foot">
                    <div>{user.full_name}</div>
                    <div className="small">{user.role === 'commission' ? 'Staj komisyonu' : user.email}</div>
                    <button className="link" onClick={logout}>Çıkış</button>
                  </div>
                </aside>
              )}
              <main>
                <Routes>
                  <Route path="/giris" element={<Login />} />
                  <Route path="/kayit" element={<Register />} />
                  <Route path="/dogrula" element={<Verify />} />
                  {!user && <Route path="*" element={<Navigate to="/giris" replace />} />}
                  {user?.role === 'student' && (
                    <>
                      <Route path="/bilgi" element={<InfoPage />} />
                      <Route path="/" element={<StudentHome />} />
                      <Route path="/basvuru/yeni" element={<ApplicationWizard />} />
                      <Route path="/basvuru/:id/adim" element={<ApplicationWizard />} />
                      <Route path="/basvuru/:id" element={<ApplicationDetail />} />
                    </>
                  )}
                  {user?.role === 'commission' && (
                    <>
                      <Route path="/" element={<CommissionHome />} />
                      <Route path="/basvuru/:id" element={<ApplicationDetail />} />
                      <Route path="/takvim" element={<CalendarPage />} />
                    </>
                  )}
                  {user && <Route path="*" element={<Navigate to="/" replace />} />}
                </Routes>
              </main>
            </div>
          }
        />
      </Routes>
    </AuthContext.Provider>
  )
}
