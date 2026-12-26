import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../App'
import { api, fmtDateTime, type Notification } from '../api'

const BellIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-1.7 1.7A1 1 0 0 0 4 19.4h16a1 1 0 0 0 .7-1.7Z" />
  </svg>
)

export const PersonIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path fill="currentColor" d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.2-8 5v1.5h16V19c0-2.8-3.6-5-8-5Z" />
  </svg>
)

/** Kenar çubuğundaki bildirim çanı: tıklanınca bildirimler açılır, tek tek ya da hepsi silinir. */
export function NotificationBell() {
  const navigate = useNavigate()
  const [notes, setNotes] = useState<Notification[]>([])
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  const load = () => api<Notification[]>('/api/notifications').then(setNotes).catch(() => undefined)
  useEffect(() => {
    load()
    const t = setInterval(load, 60_000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [])

  const unread = notes.filter((n) => !n.read).length

  async function toggle() {
    setOpen(!open)
    if (!open && unread) {
      await api('/api/notifications/read', { method: 'POST' })
      setTimeout(() => setNotes((ns) => ns.map((n) => ({ ...n, read: true }))), 2500)
    }
  }

  async function remove(id: number) {
    setNotes((ns) => ns.filter((n) => n.id !== id))
    await api(`/api/notifications/${id}`, { method: 'DELETE' }).catch(load)
  }

  async function clearAll() {
    const ids = notes.map((n) => n.id)
    setNotes([])
    await Promise.all(ids.map((id) => api(`/api/notifications/${id}`, { method: 'DELETE' }).catch(() => undefined)))
  }

  return (
    <div className="bell" ref={ref}>
      <button type="button" className={`icon-btn ${open ? 'on' : ''}`} onClick={toggle} aria-label="Bildirimler" title="Bildirimler">
        <BellIcon />
        {unread > 0 && <span className="count">{unread}</span>}
      </button>
      {open && (
        <div className="dropdown notif">
          <div className="dropdown-head">
            <strong>Bildirimler</strong>
            {notes.length > 0 && <button type="button" className="link small" onClick={clearAll}>Tümünü sil</button>}
          </div>
          {notes.length === 0 && <p className="muted empty">Bildirim yok.</p>}
          <ul>
            {notes.map((n) => (
              <li key={n.id} className={n.read ? '' : 'unread'}>
                <button type="button" className="notif-body" onClick={() => {
                  if (n.link) navigate(n.link)
                  else if (n.application_id) navigate(`/basvuru/${n.application_id}`)
                  setOpen(false)
                }}>
                  <span className="notif-msg">{n.message}</span>
                  <span className="small muted">{fmtDateTime(n.created_at)}</span>
                </button>
                <button type="button" className="x" onClick={() => remove(n.id)} aria-label="Bildirimi sil" title="Sil">×</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Kenar çubuğunun altı: kişi. Tıklayınca ya da sağ tıklayınca Çıkış menüsü açılır. */
export function UserFoot() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [])

  return (
    <div className="sidebar-foot" ref={ref}>
      {open && (
        <div className="profile-menu" role="menu">
          <button type="button" role="menuitem" onClick={logout}>
            <LogoutIcon /> Çıkış yap
          </button>
        </div>
      )}
      <button type="button" className={`profile ${open ? 'on' : ''}`} aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen(!open)} onContextMenu={(e) => { e.preventDefault(); setOpen(true) }}>
        <span className="avatar"><PersonIcon /></span>
        <span className="profile-text">
          <span className="profile-name">{user?.full_name}</span>
          <span className="profile-sub">{user?.role === 'commission' ? 'Staj komisyonu' : user?.email}</span>
        </span>
      </button>
    </div>
  )
}

const LogoutIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" />
  </svg>
)
