import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { CalendarEntry } from '../api'
import './DatePicker.css'

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const DAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pa']
// Her yıl aynı güne denk gelen resmî tatiller (sunucudaki hesapla aynı liste)
const FIXED: [number, number, string][] = [
  [1, 1, 'Yılbaşı'], [4, 23, 'Ulusal Egemenlik ve Çocuk Bayramı'], [5, 1, 'Emek ve Dayanışma Günü'],
  [5, 19, "Atatürk'ü Anma, Gençlik ve Spor Bayramı"], [7, 15, 'Demokrasi ve Milli Birlik Günü'],
  [8, 30, 'Zafer Bayramı'], [10, 29, 'Cumhuriyet Bayramı'],
]

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`
const show = (v: string) => (v ? v.split('-').reverse().join('.') : '')
/** "19.06.2027" ya da "19062027" yazımını ISO tarihe çevirir. */
function parse(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})[./\s-]?(\d{1,2})[./\s-]?(\d{4})$/)
  if (!m) return null
  const [dd, mm, yy] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(yy, mm - 1, dd))
  return dt.getUTCMonth() === mm - 1 && dt.getUTCDate() === dd ? iso(yy, mm - 1, dd) : null
}

export interface DatePickerProps {
  value: string
  onChange: (iso: string) => void
  label: string
  required?: boolean
  /** Akademik takvim: tatiller, arifeler ve sınav dönemleri işaretlenir. */
  calendar?: CalendarEntry[]
  /** Hafta sonunu soluk göster (staj başlangıcı için). */
  workdays?: { saturday: boolean }
  /** Önerilen tarih (ör. yaz stajı için ilk pazartesi). */
  suggested?: string | null
  suggestedLabel?: string
  /** Seçilen tarihten bitişe kadar aralık vurgusu. */
  rangeEnd?: string | null
  /** Doğum tarihi gibi uzak yıllar için yıl seçimi aralığı. */
  years?: [number, number]
}

/**
 * Türkçe takvimli tarih seçici: tarih elle de yazılabilir (gg.aa.yyyy).
 * Tatiller ve sınav dönemleri, önerilen başlangıç ve staj aralığı takvimde görünür.
 */
export function DatePicker({ value, onChange, label, required, calendar = [], workdays, suggested, suggestedLabel, rangeEnd, years }: DatePickerProps) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(show(value))
  const base = value || suggested || (years ? `${years[1] - 5}-01-01` : new Date().toISOString().slice(0, 10))
  const [view, setView] = useState(() => ({ y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 }))

  useEffect(() => setText(show(value)), [value])
  useEffect(() => {
    if (!open) return
    const b = value || suggested || (years ? `${years[1] - 5}-01-01` : '')
    if (b) setView({ y: Number(b.slice(0, 4)), m: Number(b.slice(5, 7)) - 1 })
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  /** Bir günün takvimdeki anlamı: tatil, arife, sınav. */
  const marks = useMemo(() => {
    const map = new Map<string, { kind: 'tatil' | 'arife' | 'sinav'; label: string }>()
    for (const y of [view.y - 1, view.y, view.y + 1])
      for (const [m, d, l] of FIXED) map.set(iso(y, m - 1, d), { kind: 'tatil', label: l })
    for (const e of calendar) {
      if (e.kind === 'ders') continue
      const cur = new Date(`${e.start}T12:00:00Z`)
      const end = new Date(`${e.end}T12:00:00Z`)
      for (let i = 0; cur <= end && i < 120; i++) {
        const k = cur.toISOString().slice(0, 10)
        if (!(map.get(k)?.kind === 'tatil')) map.set(k, { kind: e.kind, label: e.label })
        cur.setUTCDate(cur.getUTCDate() + 1)
      }
    }
    return map
  }, [calendar, view.y])

  const first = new Date(Date.UTC(view.y, view.m, 1))
  const lead = (first.getUTCDay() + 6) % 7
  const count = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate()
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)]
  while (cells.length % 7) cells.push(null)
  const today = new Date().toISOString().slice(0, 10)
  const move = (delta: number) => setView(({ y, m }) => ({ y: y + Math.floor((m + delta) / 12), m: (m + delta + 12) % 12 }))
  const pick = (v: string) => {
    onChange(v)
    setOpen(false)
  }
  const yearList = years
    ? Array.from({ length: years[1] - years[0] + 1 }, (_, i) => years[1] - i)
    : Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - 1 + i)
  const monthMarks = [...marks.entries()].filter(([k]) => k.startsWith(`${view.y}-${pad(view.m + 1)}`))
  // Alt satır: ayın tatil günleri ve sınav aralıkları, tek satırda (adlar günün üzerine gelince görünür)
  const runs = (days: number[]) => {
    const out: string[] = []
    for (let i = 0; i < days.length; i++) {
      let j = i
      while (j + 1 < days.length && days[j + 1] === days[j] + 1) j++
      out.push(i === j ? `${days[i]}` : `${days[i]}–${days[j]}`)
      i = j
    }
    return out
  }
  const dayNums = (exam: boolean) => monthMarks.filter(([, v]) => (v.kind === 'sinav') === exam).map(([k]) => Number(k.slice(8))).sort((x, y) => x - y)
  const holidayDays = runs(dayNums(false))
  const examRuns = runs(dayNums(true))
  const holidayNames = [...new Set(monthMarks.filter(([, v]) => v.kind !== 'sinav').map(([, v]) => v.label))].join(', ')
  const examNames = [...new Set(monthMarks.filter(([, v]) => v.kind === 'sinav').map(([, v]) => v.label))].join(', ')

  return (
    <div className="dp" ref={box}>
      <label htmlFor={id}>{label}{required && <span className="req"> *</span>}</label>
      <div className="dp-field">
        <input id={id} value={text} placeholder="gg.aa.yyyy" inputMode="numeric" autoComplete="off"
          onChange={(e) => {
            setText(e.target.value)
            const v = parse(e.target.value)
            if (v) onChange(v)
            else if (!e.target.value) onChange('')
          }}
          onFocus={() => setOpen(true)} />
        <button type="button" className="dp-toggle" aria-label={`${label} takvimini aç`} aria-expanded={open} onClick={() => setOpen(!open)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" />
          </svg>
        </button>
      </div>
      {open && (
        <div className="dp-pop" role="dialog" aria-label={`${label} seç`}>
          <div className="dp-head">
            <button type="button" className="dp-nav" aria-label="Önceki ay" onClick={() => move(-1)}>‹</button>
            <select aria-label="Ay" value={view.m} onChange={(e) => setView({ ...view, m: Number(e.target.value) })}>
              {MONTHS.map((mn, i) => <option key={mn} value={i}>{mn}</option>)}
            </select>
            <select aria-label="Yıl" value={view.y} onChange={(e) => setView({ ...view, y: Number(e.target.value) })}>
              {(yearList.includes(view.y) ? yearList : [view.y, ...yearList]).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <button type="button" className="dp-nav" aria-label="Sonraki ay" onClick={() => move(1)}>›</button>
          </div>
          <div className="dp-grid" role="grid">
            {DAYS.map((g) => <span key={g} className="dp-dow">{g}</span>)}
            {cells.map((day, i) => {
              if (!day) return <span key={`e${i}`} />
              const k = iso(view.y, view.m, day)
              const wd = i % 7
              const mark = marks.get(k)
              const off = !!workdays && (wd === 6 || (wd === 5 && !workdays.saturday))
              const inRange = !!value && !!rangeEnd && k > value && k <= rangeEnd
              const cls = ['dp-day',
                off && 'off', mark && `m-${mark.kind}`, k === value && 'sel', inRange && 'range',
                k === rangeEnd && 'range-end', k === suggested && 'sug', k === today && 'today'].filter(Boolean).join(' ')
              const title = [mark?.label, k === suggested && suggestedLabel, off && (wd === 6 ? 'Pazar' : 'Cumartesi (çalışılmıyor)')].filter(Boolean).join(' · ')
              return (
                <button key={k} type="button" className={cls} title={title || undefined} aria-label={`${show(k)}${title ? ', ' + title : ''}`}
                  aria-pressed={k === value} onClick={() => pick(k)}>{day}</button>
              )
            })}
          </div>
          {(holidayDays.length > 0 || examRuns.length > 0) && (
            <p className="dp-line">
              {holidayDays.length > 0 && <span title={holidayNames}><i className="lg-tatil" />Tatil: {holidayDays.join(', ')}</span>}
              {examRuns.length > 0 && <span title={examNames}><i className="lg-sinav" />Sınav: {examRuns.join(', ')}</span>}
            </p>
          )}
          {suggested && suggested !== value && (
            <button type="button" className="link small dp-sug-link" onClick={() => pick(suggested)}>
              {suggestedLabel || 'Önerilen'}: {show(suggested)}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
