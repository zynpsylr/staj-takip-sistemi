import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { api, getToken, setToken, type User } from './api'
import ApplicationDetail from './pages/ApplicationDetail'
import ApplicationFormPage from './pages/ApplicationForm'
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
      <header className="topbar">
        <Link to="/" className="brand">Staj Takip Sistemi</Link>
        {user && (
          <nav>
            {user.role === 'commission' ? (
              <>
                <Link to="/">Başvurular</Link>
                <Link to="/takvim">Akademik takvim</Link>
              </>
            ) : (
              <>
                <Link to="/">Stajlarım</Link>
                <Link to="/basvuru/yeni">Yeni başvuru</Link>
              </>
            )}
            <span className="muted">{user.full_name}</span>
            <button className="link" onClick={logout}>Çıkış</button>
          </nav>
        )}
      </header>
      <main>
        <Routes>
          <Route path="/giris" element={<Login />} />
          <Route path="/kayit" element={<Register />} />
          <Route path="/dogrula" element={<Verify />} />
          {!user && <Route path="*" element={<Navigate to="/giris" replace />} />}
          {user?.role === 'student' && (
            <>
              <Route path="/" element={<StudentHome />} />
              <Route path="/basvuru/yeni" element={<ApplicationFormPage />} />
              <Route path="/basvuru/:id/duzelt" element={<ApplicationFormPage />} />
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
    </AuthContext.Provider>
  )
}
