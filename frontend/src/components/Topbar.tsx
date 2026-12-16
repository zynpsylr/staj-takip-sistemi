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
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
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
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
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
                  if (n.application_id) navigate(`/basvuru/${n.application_id}`)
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

/** Kenar çubuğunun altı: kişi simgesi, ad, e-posta ve çıkış. */
export function UserFoot() {
  const { user, logout } = useAuth()
  return (
    <div className="sidebar-foot">
      <div className="user-row">
        <span className="avatar"><PersonIcon /></span>
        <div>
          <div>{user?.full_name}</div>
          <div className="small">{user?.role === 'commission' ? 'Staj komisyonu' : user?.email}</div>
        </div>
      </div>
      <button className="link" onClick={logout}>Çıkış</button>
    </div>
  )
}
