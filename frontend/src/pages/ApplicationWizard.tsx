import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../App'
import { api, canApply, download, fmtDate, getToken, ApiError, type Application, type ApplicationForm, type Status } from '../api'
import { PdfFormEditor, type FieldRenderer } from '../components/PdfFormEditor'

const EMPTY: ApplicationForm = {
  full_name: '', tc_no: '', department: 'Bilgisayar Mühendisliği', student_no: '', phone: '', birth_date: '',
  email: '', internship_no: 1, kind: 'yaz', start_date: '', work_days: 20, saturday_included: false,
  weekdays: null, paid: false, company_name: '', company_address: '', company_staff_count: null,
  company_contact_phone: '', company_field: '', company_fax: null, company_sgk_no: null, company_email: null,
  engineer_info: null, abroad: false, supervisor_name: '', supervisor_title: '', supervisor_email: null,
  supervisor_phone: null, tax_no: null, tax_office: null, bank_name: null, iban: null, wage: null,
}

const OFFICIAL = {
  department: 'https://ceng.balikesir.edu.tr/staj',
  form: 'https://forms.gle/Yjq1EcGeLhYUyuzT7',
  documents: 'https://mf.balikesir.edu.tr/staj-evraklari',
  handbook: 'https://baunwebapi.balikesir.edu.tr/uploads/1777569601865.pdf',
  excel: 'https://baunwebapi.balikesir.edu.tr/uploads/1767788265426.xlsx',
}
const BASIS: [keyof ApplicationForm, string][] = [
  ['full_name', 'ad soyad'], ['student_no', 'öğrenci numarası'], ['email', 'e-posta'],
  ['phone', 'cep telefonu'], ['company_name', 'işyeri adı'], ['start_date', 'başlama tarihi'],
]
const WORK_WEEK = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']

const COUNTED: Status[] = ['onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi', 'defter_bekleniyor',
  'defter_incelemede', 'defter_duzeltme_istendi', 'staj_onaylandi', 'aktarildi']

const REQUIRED: [keyof ApplicationForm, string][] = [
  ['full_name', 'ad soyad'], ['tc_no', 'T.C. kimlik no'], ['student_no', 'öğrenci numarası'], ['phone', 'telefon'], ['email', 'e-posta'],
  ['company_name', 'işyeri adı'], ['company_contact_phone', 'işyeri telefonu'], ['company_address', 'işyeri adresi (EK-2 / EK-3)'],
  ['supervisor_name', 'işveren/yetkili adı'],
]

const EK3_FIELDS: (keyof ApplicationForm)[] = ['full_name', 'tc_no', 'student_no', 'phone', 'birth_date', 'start_date',
  'work_days', 'email', 'company_name', 'company_address', 'company_staff_count', 'company_contact_phone']

type Delivery = { days_left: number; state: 'normal' | 'esnek' | 'kapali'; normal_deadline: string; final_deadline: string }

const PREVIEW_HEADER: Record<string, string> = {
  preview_document_no: 'Doküman no', preview_publication_date: 'İlk yayın tarihi',
  preview_revision_date: 'Revizyon tarihi', preview_revision_no: 'Revizyon no', preview_page_no: 'Sayfa no',
}

type Panel = 'ek1' | 'ek2' | 'ek3' | 'transkript'
type Draft = { form: ApplicationForm; synced: boolean; at: string }

const formNameOf = (f: ApplicationForm) => (f.kind === 'donem_ici' ? 'EK-1A' : 'EK-1')

export const draftKey = (userId: number, appId: number | 'yeni') => `staj-taslak-${userId}-${appId}`

function pick(a: Application): ApplicationForm {
  const f = { ...EMPTY }
  for (const k of Object.keys(EMPTY) as (keyof ApplicationForm)[]) (f as Record<string, unknown>)[k] = a[k] ?? EMPTY[k]
  return f
}

const canSave = (f: ApplicationForm) => Number(f.work_days) > 0

function payload(f: ApplicationForm) {
  const blank = (v: string | null) => (v === '' ? null : v)
  return {
    ...f,
    birth_date: f.birth_date || null,
    start_date: f.start_date || null,
    work_days: Number(f.work_days),
    company_staff_count: f.company_staff_count ? Number(f.company_staff_count) : null,
    weekdays: f.kind === 'donem_ici' ? f.weekdays : null,
    company_fax: blank(f.company_fax), company_sgk_no: blank(f.company_sgk_no), company_email: blank(f.company_email),
    engineer_info: blank(f.engineer_info), supervisor_email: blank(f.supervisor_email),
    supervisor_phone: blank(f.supervisor_phone), tax_no: blank(f.tax_no), tax_office: blank(f.tax_office),
    bank_name: blank(f.bank_name), iban: blank(f.iban), wage: blank(f.wage),
  }
}

const selectedWorkdays = (f: ApplicationForm) =>
  new Set((f.weekdays ?? []).filter((i) => i >= 0 && i <= (f.saturday_included ? 5 : 4)))

function invalidStartDay(f: ApplicationForm) {
  const day = f.start_date ? new Date(`${f.start_date}T12:00:00Z`).getUTCDay() : null
  return day === 0 || (day === 6 && !f.saturday_included)
}

function missingBasics(f: ApplicationForm) {
  const missing = BASIS.filter(([k]) => !String(f[k] ?? '').trim()).map(([, label]) => label)
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) missing.push('geçerli e-posta')
  const count = Number(f.work_days)
  if (!Number.isFinite(count) || count < 1 || count > 60 || count * 2 % 1 !== 0) missing.push('geçerli iş günü sayısı')
  if (f.kind === 'donem_ici' && selectedWorkdays(f).size < 3) missing.push('haftada en az 3 çalışma günü')
  if (invalidStartDay(f)) missing.push('geçerli başlangıç günü')
  return missing
}

const d = (iso: string | null | undefined) => (iso ? fmtDate(iso) : '')
const time = () => new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })

/**
 * Başvuru: resmi formlar (EK-1/EK-1A, EK-2) ekranda büyük PDF olarak açılır ve doğrudan üzerinde doldurulur,
 * EK-3 Excel satırı gibi doldurulur. Her değişiklik taslak olarak kendiliğinden kaydedilir.
 */
export default function ApplicationWizard() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [app, setApp] = useState<Application | null>(null)
  const [form, setForm] = useState<ApplicationForm | null>(null)
  const [panel, setPanel] = useState<Panel>('ek1')
  const [step, setStep] = useState<1 | 2 | 3>(id ? 2 : 1)
  const [endDate, setEndDate] = useState<string | null>(null)
  const [calendarError, setCalendarError] = useState('')
  const [earliestSummer, setEarliestSummer] = useState<string | null>(null)
  const [delivery, setDelivery] = useState<Delivery | null>(null)
  const [headerNotes, setHeaderNotes] = useState<Record<string, string>>({})
  const [previous, setPrevious] = useState('Yok')
  const autoNo = useRef(1)
  const [limitFull, setLimitFull] = useState(false)
  const [saveState, setSaveState] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sendMsg, setSendMsg] = useState('')

  const appRef = useRef<Application | null>(null)
  const formRef = useRef<ApplicationForm | null>(null)
  const dirty = useRef(false)
  const saving = useRef<Promise<Application | null> | null>(null)
  const mounted = useRef(true)
  appRef.current = app
  formRef.current = form

  const key = useCallback((appId: number | 'yeni') => draftKey(user!.id, appId), [user])

  // İlk yükleme: sunucudaki başvuru, kaydedilmemiş yerel taslak varsa o öncelikli
  useEffect(() => {
    mounted.current = true
    if (id && appRef.current?.id === Number(id)) return
    const local = (k: number | 'yeni'): Draft | null => {
      try {
        return JSON.parse(localStorage.getItem(key(k)) ?? 'null')
      } catch {
        return null
      }
    }
    if (!id) {
      const dr = local('yeni')
      if (dr) {
        setForm({ ...EMPTY, ...dr.form })
      } else {
        setForm({ ...EMPTY, full_name: user?.full_name ?? '', email: user?.email ?? '', student_no: user?.student_no ?? '' })
      }
      return
    }
    api<Application>(`/api/applications/${id}`).then((a) => {
      setApp(a)
      const dr = local(a.id)
      const loaded = dr && !dr.synced ? { ...EMPTY, ...dr.form } : pick(a)
      setForm(loaded)
      if (missingBasics(loaded).length) setStep(1)
      if (dr && !dr.synced) dirty.current = true
    })
  }, [id, key, user])

  useEffect(() => {
    api<Application[]>('/api/applications').then((list) => {
      setLimitFull(!canApply(list.filter((o) => o.id !== Number(id))))
      const done = list.filter((o) => o.id !== Number(id) && COUNTED.includes(o.status))
      autoNo.current = Math.min(2, list.filter((o) => o.id !== Number(id) && !['taslak', 'duzeltme_istendi'].includes(o.status)).length + 1)
      setPrevious(done.length ? done.map((o) => `${o.work_days} gün (${o.kind === 'yaz' ? 'yaz' : 'dönem içi'})`).join(', ') : 'Yok')
    })
  }, [id])

  // Bitiş tarihini akademik takvim ve tatillere göre canlı hesapla
  useEffect(() => {
    let active = true
    setDelivery(null)
    setEndDate(null)
    setEarliestSummer(null)
    setCalendarError('')
    if (!form?.start_date || !canSave(form)) return
    if (form.kind === 'donem_ici' && (form.weekdays?.filter((i) => i >= 0 && i <= (form.saturday_included ? 5 : 4)).length ?? 0) < 3) return
    const p = new URLSearchParams({ start: form.start_date, days: String(form.work_days), saturday: String(form.saturday_included) })
    if (form.kind === 'donem_ici' && form.weekdays?.length) p.set('weekdays', form.weekdays.join(','))
    api<{ end_date: string; earliest_summer_start: string | null; delivery: Delivery }>(`/api/calendar/end-date?${p}`)
      .then((r) => { if (active) { setEndDate(r.end_date); setDelivery(r.delivery); setEarliestSummer(r.earliest_summer_start) } })
      .catch(() => { if (active) setCalendarError('Bitiş tarihi hesaplanamadı. Tarihlerini veya bağlantını kontrol et.') })
    return () => { active = false }
  }, [form?.start_date, form?.work_days, form?.saturday_included, form?.kind, form?.weekdays])

  const writeLocal = useCallback((f: ApplicationForm, synced: boolean) => {
    const k = key(appRef.current?.id ?? 'yeni')
    if (synced) localStorage.removeItem(k)
    else localStorage.setItem(k, JSON.stringify({ form: f, synced, at: new Date().toISOString() } satisfies Draft))
  }, [key])

  /** Taslağı boş alanlarla da sunucuya kaydeder. create: hiç değişiklik yoksa bile taslağı oluşturur. */
  const flush = useCallback(async (create = false): Promise<Application | null> => {
    if (saving.current) await saving.current
    const f = formRef.current
    if (!f || (!dirty.current && !(create && !appRef.current))) return appRef.current
    if (!canSave(f)) {
      setSaveState('Taslak bu cihazda saklandı')
      return appRef.current
    }
    const cur = appRef.current
    dirty.current = false
    setSaveState('Kaydediliyor…')
    const run = (async () => {
      try {
        const a = await api<Application>(cur ? `/api/applications/${cur.id}` : '/api/applications', {
          method: cur ? 'PUT' : 'POST',
          body: JSON.stringify(payload(cur ? f : { ...f, internship_no: autoNo.current })),
        })
        appRef.current = a
        if (!cur) localStorage.removeItem(key('yeni'))
        if (formRef.current === f) writeLocal(f, true)
        if (mounted.current) {
          setApp(a)
          setSaveState(`Kaydedildi ${time()}`)
          if (!cur) navigate(`/basvuru/${a.id}/adim`, { replace: true })
        }
        return a
      } catch (e) {
        dirty.current = true
        if (mounted.current) setSaveState(`Kaydedilemedi: ${(e as ApiError).message}`)
        return cur
      } finally {
        saving.current = null
      }
    })()
    saving.current = run
    return run
  }, [key, navigate, writeLocal])

  const set = useCallback(<K extends keyof ApplicationForm>(k: K, v: ApplicationForm[K]) => {
    setForm((f) => {
      if (!f) return f
      const next = { ...f, [k]: v }
      if (k === 'kind' && v === 'yaz') next.work_days = 20
      if (k === 'saturday_included' && v === false) next.weekdays = next.weekdays?.filter((day) => day !== 5) ?? null
      dirty.current = true
      writeLocal(next, false)
      return next
    })
    setSaveState('Kaydediliyor…')
  }, [writeLocal])

  // Yazmayı bırakınca kısa bir süre sonra sunucuya kaydet
  useEffect(() => {
    if (!form || !dirty.current) return
    const t = setTimeout(() => void flush(), 1200)
    return () => clearTimeout(t)
  }, [form, flush])

  // Sekme kapanırken ya da sayfadan çıkarken son değişiklikleri kaydet
  useEffect(() => {
    const leave = () => {
      const f = formRef.current
      const cur = appRef.current
      if (!f || !dirty.current) return
      writeLocal(f, false)
      if (cur && canSave(f)) {
        fetch(`/api/applications/${cur.id}`, {
          method: 'PUT', keepalive: true, body: JSON.stringify(payload(f)),
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        })
      }
    }
    const onHide = () => document.visibilityState === 'hidden' && leave()
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', onHide)
      mounted.current = false
      void flush()
    }
  }, [flush, writeLocal])

  async function upload(kind: 'ek1' | 'ek2' | 'transkript', file: File) {
    setError('')
    if (!/\.pdf$/i.test(file.name)) return setError('Lütfen PDF dosyası seç.')
    const a = await flush(true)
    if (!a) return setError('Taslak kaydedilemedi. Tekrar dene.')
    const body = new FormData()
    body.set('file', file)
    setBusy(true)
    try {
      const res = await fetch(`/api/applications/${a.id}/documents/${kind}`, {
        method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body,
      })
      const data = await res.json()
      if (!res.ok) return setError(typeof data.detail === 'string' ? data.detail : 'Dosya yüklenemedi')
      setApp(data)
    } catch {
      setError('Dosya yüklenemedi. Bağlantını kontrol edip tekrar dene.')
    } finally {
      setBusy(false)
    }
  }

  async function downloadForm(which: 'ek1' | 'ek2' | 'ek3', blank?: string, title?: string) {
    setError('')
    const a = await flush(!blank)
    if (!a && blank) return download(`/api/forms/blank/${blank}`, `${title}.pdf`) // henüz bir şey yazılmadıysa boş form
    if (!a) return setError('Taslak kaydedilemedi. Tekrar dene.')
    const names = { ek1: a.kind === 'yaz' ? 'EK-1' : 'EK-1A', ek2: 'EK-2', ek3: 'EK-3' }
    const ext = which === 'ek3' ? 'xlsx' : 'pdf'
    await download(`/api/applications/${a.id}/forms/${which}?download=true`, `${names[which]}_${a.student_no || 'staj'}.${ext}`)
  }

  /** Doldurulmuş formu cihazın paylaş menüsüyle (WhatsApp, e-posta, Drive…) paylaşır. */
  async function shareForm(which: 'ek1' | 'ek2', blank: string, title: string) {
    setSendMsg('')
    const a = await flush()
    const url = a ? `/api/applications/${a.id}/forms/${which}` : `/api/forms/blank/${blank}`
    const res = await fetch(url, { headers: { Authorization: `Bearer ${getToken()}` } })
    if (!res.ok) return setSendMsg('Form hazırlanamadı')
    const name = `${which === 'ek1' ? formNameOf(form!) : 'EK-2'}_${form?.student_no || 'staj'}.pdf`
    const file = new File([await res.blob()], name, { type: 'application/pdf' })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title })
      } catch {
        /* kullanıcı paylaşımı kapattı */
      }
      return
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = name
    link.click()
    setSendMsg('PDF indirildi')
  }

  async function submit() {
    if (busy || !delivery || !endDate || delivery.state === 'kapali') return
    setError('')
    setBusy(true)
    try {
      const a = await flush()
      if (!a || dirty.current) throw new ApiError('Bilgiler kaydedilemedi. Kontrol edip tekrar dene.')
      await api(`/api/applications/${a.id}/submit`, { method: 'POST' })
      navigate(`/basvuru/${a.id}`)
    } catch (err) {
      setError((err as ApiError).message)
    } finally {
      setBusy(false)
    }
  }

  if (app && !['taslak', 'duzeltme_istendi'].includes(app.status))
    return (
      <div className="card wide">
        <p>Bu başvuru gönderildi, artık değiştirilemez.</p>
        <Link to={`/basvuru/${app.id}`}>Başvuruya git</Link>
      </div>
    )
  if (!form) return <p>Yükleniyor…</p>

  // ---- PDF kutularına giriş alanları ----
  const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))
  const input = (k: keyof ApplicationForm, props: Record<string, unknown> = {}) => (
    <input className="pf-input" value={str(form[k])} onChange={(e) => set(k, e.target.value as never)} {...props} />
  )
  const ro = (text: string, hint = 'Otomatik doldurulur') => <span className="pf-ro" title={hint}>{text}</span>
  const eh = (k: 'abroad' | 'saturday_included' | 'paid') => (
    <select className="pf-input" value={form[k] ? 'E' : 'H'} onChange={(e) => set(k, e.target.value === 'E')}>
      <option value="H">H</option>
      <option value="E">E</option>
    </select>
  )
  /** Gün seçimi; Cumartesi işaretlenince "Cumartesi çalışılıyor" da Evet olur. */
  const toggleDay = (i: number) => {
    const cur = (form.weekdays ?? []).filter((x) => x !== 5 || form.saturday_included)
    if (i === 5 && !form.saturday_included) set('saturday_included', true)
    set('weekdays', cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort())
  }
  const day = (i: number) => (
    <label className="pf-check">
      <input type="checkbox" checked={(i !== 5 || form.saturday_included) && (form.weekdays?.includes(i) ?? false)} onChange={() => toggleDay(i)} />
      <span>{(i !== 5 || form.saturday_included) && form.weekdays?.includes(i) ? 'X' : ''}</span>
    </label>
  )
  const part = (iso: string | null, p: 'd' | 'm' | 'y') => {
    if (!iso) return ''
    const [y, m, dd] = iso.split('-')
    return p === 'd' ? dd : p === 'm' ? m : y.slice(2)
  }
  const kindLabel = form.kind === 'yaz' ? 'yaz' : 'dönem içi'

  const render = (onEk2: boolean): FieldRenderer => (k) => {
    const headerLabel = PREVIEW_HEADER[k]
    if (headerLabel) return (
      <input className="pf-input pf-preview-header" aria-label={`${headerLabel} (yalnızca önizleme)`}
        value={headerNotes[k] || ''} maxLength={32}
        onChange={(e) => setHeaderNotes((current) => ({...current, [k]: e.target.value}))} />
    )
    switch (k) {
      case 'department_short': return ro('Bilgisayar')
      case 'department': return ro(form.department)
      case 'tc': return input('tc_no', { inputMode: 'numeric', maxLength: 11, placeholder: 'T.C. kimlik no' })
      case 'name': return input('full_name', { placeholder: 'Adı soyadı' })
      case 'student_no': return input('student_no', { placeholder: 'Öğrenci no' })
      case 'previous': return ro(previous, 'Daha önce onaylanan stajların, sistem doldurur')
      case 'birth': return input('birth_date', { type: 'date', title: 'Doğum tarihi' })
      case 'contact':
        return (
          <span className="pf-pair">
            {input('email', { type: 'email', placeholder: 'e-posta' })}
            {input('phone', { placeholder: 'telefon', inputMode: 'tel' })}
          </span>
        )
      case 'company_name': return input('company_name', { placeholder: 'İşyerinin adı' })
      case 'company_field': return input('company_field', { placeholder: 'Faaliyet alanı' })
      case 'company_phone': return input('company_contact_phone', { placeholder: 'Telefon' })
      case 'company_fax': return input('company_fax', { placeholder: 'Faks' })
      case 'company_email': return input('company_email', { type: 'email', placeholder: 'E-posta' })
      case 'company_sgk': return input('company_sgk_no', { placeholder: 'SGK sicil no' })
      case 'company_address': return input('company_address', { placeholder: 'İşyeri adresi' })
      case 'staff': return input('company_staff_count', { type: 'number', min: 1, placeholder: 'Sayı' })
      case 'engineers': return input('engineer_info', { placeholder: 'ör. 3 bilgisayar mühendisi' })
      case 'abroad': return eh('abroad')
      case 'saturday': return eh('saturday_included')
      case 'paid': return eh('paid')
      case 'start': return onEk2 ? ro(d(form.start_date), 'EK-1 formundaki başlama tarihi') : input('start_date', { type: 'date', title: 'Başlama tarihi' })
      case 'end': return ro(endDate ? d(endDate) : '', 'Gün sayısına, resmi tatillere ve akademik takvime göre hesaplanır')
      case 'kind_days':
        return (
          <span className="pf-pair">
            <span className="pf-ro" title={`Zorunlu staj (${kindLabel})`}>{form.kind === 'yaz' ? 'Yaz' : 'Dönem içi'} /</span>
            <input className="pf-input pf-num" type="number" min={1} max={60} step={0.5} value={str(form.work_days)}
              onChange={(e) => set('work_days', e.target.value as never)} title="İş günü sayısı" readOnly={form.kind === 'yaz'} />
            <span className="pf-ro">iş günü</span>
          </span>
        )
      case 'days': return ro(`${form.work_days} iş günü`, 'EK-1 formundaki gün sayısı')
      case 'sup_name': return input('supervisor_name', { placeholder: 'Adı soyadı' })
      case 'sup_title': return input('supervisor_title', { placeholder: 'Görev unvanı' })
      case 'sup_email': return input('supervisor_email', { type: 'email', placeholder: 'E-posta' })
      case 'sup_phone': return input('supervisor_phone', { placeholder: 'Telefon' })
      case 'tax_no': return input('tax_no', { placeholder: 'Vergi no' })
      case 'tax_office': return input('tax_office', { placeholder: 'Vergi dairesi' })
      case 'bank': return input('bank_name', { placeholder: 'Banka / şube' })
      case 'iban_no_tr':
        return (
          <input className="pf-input" placeholder="IBAN (TR'den sonrası)" value={str(form.iban).replace(/^TR/i, '')}
            onChange={(e) => set('iban', e.target.value ? `TR${e.target.value.replace(/^TR/i, '')}` : '')} />
        )
      case 'wage': return input('wage', { inputMode: 'decimal', placeholder: 'Ücret' })
      case 'start_d': return ro(part(form.start_date, 'd'))
      case 'start_m': return ro(part(form.start_date, 'm'))
      case 'start_y': return ro(part(form.start_date, 'y'))
      case 'end_d': return ro(part(endDate, 'd'))
      case 'end_m': return ro(part(endDate, 'm'))
      case 'end_y': return ro(part(endDate, 'y'))
      default:
        if (/^wd\d$/.test(k)) return day(Number(k.slice(2)))
        return null
    }
  }

  // ---- durumlar ----
  const docOf = (k: string) => app?.documents.find((x) => x.kind === k && x.active)
  const ek1Doc = docOf('ek1')
  const ek2Doc = docOf('ek2')
  const trDoc = docOf('transkript')
  const donem = form.kind === 'donem_ici'
  const formName = donem ? 'EK-1A' : 'EK-1'
  const ek2Info = !!(form.tax_no && form.tax_office && form.bank_name && form.iban)
  // EK-3 satırındaki öğrencinin doldurduğu bütün sütunlar; 2. ve 3. adım aynı sonucu gösterir.
  const ek3Done = EK3_FIELDS.every((k) => !!form[k]) && (!form.paid || ek2Info)
  const ek3State = ek3Done ? 'Hazır' : 'Eksik bilgi var'
  const emptyFields = REQUIRED.filter(([k]) => !String(form[k] ?? '').trim()).map(([, l]) => l)
  const basisMissing = missingBasics(form)
  const selectedDays = selectedWorkdays(form)
  const scheduleMissing = donem && selectedDays.size < 3
  const invalidStart = invalidStartDay(form)
  const pastSummerSuggestion = !donem && earliestSummer && form.start_date && form.start_date < earliestSummer
  const infoMissing = [
    !form.birth_date && 'doğum tarihi',
    !form.start_date && 'staj başlama tarihi',
    !donem && Number(form.work_days) !== 20 && 'yaz stajının süresi 20 iş günü olmalı',
    ...emptyFields,
    form.paid && !ek2Info && 'firma vergi no, vergi dairesi, banka ve IBAN',
    scheduleMissing && 'dönem içi staj için haftada en az 3 çalışma günü',
    invalidStart && 'başlangıç günü çalışma günlerinden biri olmalı',
    form.start_date && !endDate && !scheduleMissing && (calendarError || 'bitiş tarihi henüz hesaplanmadı'),
  ].filter(Boolean) as string[]
  const docsMissing = [
    !ek1Doc && `İmzalı ve kaşeli ${formName}`,
    form.paid && !ek2Doc && 'Öğrenci ve firma imzalı EK-2',
    donem && !trDoc && 'Transkript',
  ].filter(Boolean) as string[]
  const missing = [
    limitFull && app?.status !== 'duzeltme_istendi' && 'İki staj hakkını doldurdun, yeni başvuru gönderilemez.',
    infoMissing.length > 0 && `Bilgiler: ${infoMissing.join(', ')}`,
    ...docsMissing.map((d) => `Belge: ${d}`),
  ].filter(Boolean) as string[]

  const tabs: { k: Panel; title: string; state: string; ok: boolean }[] = [
    { k: 'ek1', title: `${formName} Staj Kabul Formu`,
      state: ek1Doc ? 'Eklendi' : 'Eklenmedi', ok: !!ek1Doc },
    ...(form.paid ? [{ k: 'ek2' as Panel, title: 'EK-2 İşsizlik Fonu Bilgi Formu',
      state: ek2Doc ? 'Eklendi' : 'Eklenmedi', ok: !!ek2Doc }] : []),
    { k: 'ek3', title: 'EK-3 Staj bürosu listesi',
      state: ek3State, ok: ek3Done },
    ...(donem ? [{ k: 'transkript' as Panel, title: 'Transkript',
      state: trDoc ? 'Eklendi' : 'Eklenmedi', ok: !!trDoc }] : []),
  ]

  const addButton = (kind: 'ek1' | 'ek2' | 'transkript', doc: typeof ek1Doc, label = 'Formu ekle') => (
    <div className="add-file">
      <label className={`button ${doc ? 'secondary' : ''}`}>
        {doc ? 'Değiştir' : label}
        <input type="file" accept="application/pdf,.pdf" disabled={busy} hidden
          onChange={(e) => e.target.files?.[0] && upload(kind, e.target.files[0])} />
      </label>
      {doc && <span className="file-name">{doc.original_name}</span>}
    </div>
  )

  const toolbar = (which: 'ek1' | 'ek2', blank: string, title: string) => (
    <div className="pdf-toolbar">
      {addButton(which, which === 'ek1' ? ek1Doc : ek2Doc, 'İmzalı formu ekle')}
      <span className="spacer" />
      <button type="button" className="secondary" onClick={() => shareForm(which, blank, title)}>Paylaş</button>
      <button type="button" onClick={() => downloadForm(which, blank, title)}>PDF indir</button>
    </div>
  )

  // ---- 1. adım: başvuru bilgileri ----
  const field = (k: keyof ApplicationForm, label: string, props: Record<string, unknown> = {}) => (
    <label>
      {label}{props.required ? <span className="req"> *</span> : null}
      <input value={str(form[k])} onChange={(e) => set(k, e.target.value as never)} {...props} />
    </label>
  )
  const yesNo = (k: 'saturday_included' | 'paid' | 'abroad', label: string) => (
    <label>
      {label}
      <select value={form[k] ? 'E' : 'H'} onChange={(e) => set(k, e.target.value === 'E')}>
        <option value="H">Hayır</option>
        <option value="E">Evet</option>
      </select>
    </label>
  )
  const DAYS = WORK_WEEK

  const goto = (n: 1 | 2 | 3) => {
    if (n === 2 && step === 1) setPanel('ek1')
    setStep(n)
    setError('')
    setSendMsg('')
    window.scrollTo({ top: 0 })
  }

  // ---- 3. adım: önizleme ----
  const yn = (v: boolean | null) => (v ? 'Evet' : 'Hayır')
  const review: [string, [string, string][]][] = [
    ['Staj', [
      ['Staj türü', donem ? 'Dönem içi staj (EK-1A)' : 'Yaz / ara dönem stajı (EK-1)'],
      ['Tarihler', `${d(form.start_date)} – ${endDate ? d(endDate) : '—'}`],
      ['İş günü', `${form.work_days}`],
      ...(donem ? [['Çalışılan günler', (form.weekdays ?? []).map((i) => DAYS[i]).join(', ') || '—'] as [string, string]] : []),
      ['Cumartesi çalışılıyor', yn(form.saturday_included)],
      ['Ücret alıyor', yn(form.paid)],
      ['Yurt dışı', yn(form.abroad)],
    ]],
    ['Öğrenci', [
      ['Ad soyad', form.full_name], ['T.C. kimlik no', form.tc_no], ['Öğrenci no', form.student_no],
      ['Doğum tarihi', d(form.birth_date)], ['E-posta', form.email], ['Telefon', form.phone],
    ]],
    ['İşyeri', [
      ['Adı', form.company_name], ['SGK sicil no', str(form.company_sgk_no)], ['Faaliyet alanı', form.company_field],
      ['Adres', form.company_address], ['Telefon', form.company_contact_phone], ['E-posta', str(form.company_email)],
      ['Çalışan sayısı', str(form.company_staff_count)], ['Mühendis sayısı', str(form.engineer_info)],
    ]],
    ['İşveren / yetkili', [
      ['Ad soyad', form.supervisor_name], ['Unvan', form.supervisor_title],
      ['E-posta', str(form.supervisor_email)], ['Telefon', str(form.supervisor_phone)],
    ]],
    ...(form.paid ? [['Ücret ve firma bilgileri (EK-2)', [
      ['Vergi no / dairesi', `${str(form.tax_no)} / ${str(form.tax_office)}`], ['Banka', str(form.bank_name)],
      ['IBAN', str(form.iban)], ['Ücret', str(form.wage)],
    ]] as [string, [string, string][]]] : []),
  ]
  const docRows: { label: string; doc?: typeof ek1Doc; ok: boolean; state: string }[] = [
    { label: `İmzalı ${formName} Staj Kabul Formu`, doc: ek1Doc, ok: !!ek1Doc, state: 'Eklenmedi' },
    ...(form.paid ? [{ label: 'İmzalı EK-2 İşsizlik Fonu Bilgi Formu', doc: ek2Doc, ok: !!ek2Doc, state: 'Eklenmedi' }] : []),
    { label: 'EK-3 Staj bürosu listesi', ok: ek3Done, state: ek3State },
    ...(donem ? [{ label: 'Transkript', doc: trDoc, ok: !!trDoc, state: 'Eklenmedi' }] : []),
  ]

  const stepDone = [infoMissing.length === 0, docsMissing.length === 0, false]
  const STEP_NAMES = ['Bilgi girişi', 'PDF ve belgeler', 'Ön izleme ve gönder']

  return (
    <div className="wizard">
      <div className="row-between">
        <h1>{app?.status === 'duzeltme_istendi' ? 'Başvuruyu düzelt' : 'Staj başvurusu'}</h1>
        <span className={`save-state ${saveState.startsWith('Kaydedilemedi') ? 'error' : ''}`}>{saveState}</span>
      </div>
      {delivery && (
        <p className={delivery.state === 'kapali' ? 'error' : 'muted small'} role="status">
          {delivery.state === 'kapali'
            ? 'Gönderim kapalı: staj başlangıcına en az 10 takvim günü kalmalı. Taslak kaydedilebilir.'
            : delivery.state === 'esnek'
              ? `Başlangıca ${delivery.days_left} takvim günü kaldı. Normal teslim süresi geçti ama uyarıyla gönderebilirsin.`
              : `Normal teslim: ${d(delivery.normal_deadline)}. Bu sistemdeki son gönderim: ${d(delivery.final_deadline)}.`}
        </p>
      )}
      {app?.commission_note && app.status === 'duzeltme_istendi' && <p><strong>Hocanın notu:</strong> {app.commission_note}</p>}

      <ol className="wiz-steps">
        {STEP_NAMES.map((n, i) => (
          <li key={n} className={step === i + 1 ? 'current' : stepDone[i] ? 'done' : ''}>
            <button type="button" aria-current={step === i + 1 ? 'step' : undefined} onClick={() => goto((i + 1) as 1 | 2 | 3)}>
              <span className="dot">{step !== i + 1 && stepDone[i] ? '✓' : i + 1}</span>{n}
            </button>
          </li>
        ))}
      </ol>
      {step > 1 && basisMissing.length > 0 && (
        <p className="muted small" role="status">
          Bilgi girişinde eksikler var: {basisMissing.join(', ')}. Bu adıma göz atabilirsin, ama belge eklemek ve göndermek için önce{' '}
          <button type="button" className="link" onClick={() => goto(1)}>bilgi girişini tamamla</button>.
        </p>
      )}

      {step === 1 && (
        <form className="card gform" noValidate onSubmit={(e) => { e.preventDefault(); goto(2) }}>
          <fieldset>
            <legend>Staj</legend>
            <div className="seg" role="group" aria-label="Staj türü">
              <button type="button" className={!donem ? 'on' : ''} onClick={() => set('kind', 'yaz')}>Yaz / ara dönem stajı (EK-1)</button>
              <button type="button" className={donem ? 'on' : ''} onClick={() => set('kind', 'donem_ici')}>Dönem içi staj (EK-1A)</button>
            </div>
            {donem && <p className="muted small">Bölüm sayfasındaki dönem içi başvuru penceresi ayın 10’u dahil. Haftada en az üç gün seç; ders veya sınavın olan günleri seçme.</p>}
            <div className="cols">
              {field('start_date', 'Başlama tarihi', { type: 'date', required: true })}
              {field('work_days', 'Staj gün sayısı (iş günü)', { type: 'number', min: 1, max: 60, step: 0.5, required: true, readOnly: !donem })}
              {!donem && Number(form.work_days) !== 20 && <button type="button" className="secondary" onClick={() => set('work_days', 20)}>20 iş gününe düzelt</button>}
              {yesNo('saturday_included', 'Cumartesi günü çalışılıyor mu?')}
              {yesNo('paid', 'Ücret alıyor musun?')}
              <label>
                Hesaplanan bitiş tarihi
                <input value={endDate ? d(endDate) : ''} readOnly placeholder="Otomatik hesaplanır" className="readonly" />
              </label>
            </div>
            {invalidStart && <p className="error">Başlangıç pazar günü veya çalışılmayan cumartesi olamaz.</p>}
            {calendarError && <p className="error">{calendarError}</p>}
            {!!pastSummerSuggestion && <p className="muted small">Takvimde yaz stajı için önerilen ilk pazartesi {d(earliestSummer)}. Daha erken bir tarih seçtiysen komisyonla kontrol et.</p>}
            <p className="muted small">Pazar ve resmî tatiller sayılmaz. Cumartesiyi yalnızca işyeri çalışıyorsa seç; uygunluğunu komisyon kontrol eder.</p>
            {donem && (
              <div className="weekdays">
                <span className="weekdays-label">Çalışılacak günler (en az 3)</span>
                {DAYS.map((g, i) => (
                  <label key={g} className="inline">
                    <input type="checkbox" checked={selectedDays.has(i)} onChange={() => toggleDay(i)} /> {g}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <fieldset>
            <legend>Öğrencinin</legend>
            <div className="cols">
              {field('full_name', 'Adı soyadı', { required: true })}
              {field('student_no', 'Öğrenci numarası', { required: true })}
              {field('email', 'E-posta', { type: 'email', required: true })}
              {field('phone', 'Cep telefonu', { required: true, placeholder: '05xx xxx xx xx' })}
            </div>
          </fieldset>
          <fieldset>
            <legend>Staj yeri</legend>
            {field('company_name', 'İşyeri adı', { required: true })}
          </fieldset>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="wiz-nav">
            <span />
            <button type="submit">Belgelere geç</button>
          </div>
        </form>
      )}

      {step === 2 && (
        <>
          <div className="tabs" role="tablist" aria-label="Başvuru belgeleri">
            {tabs.map((t) => (
              <button key={t.k} type="button" role="tab" aria-selected={panel === t.k} className={panel === t.k ? 'active' : ''}
                onClick={() => { setPanel(t.k); setSendMsg('') }}>
                <span className={`status-dot ${t.ok ? 'ok' : ''}`} aria-hidden="true" />
                {t.title}
                <span className="tab-state">{t.state}</span>
              </button>
            ))}
          </div>

          {panel === 'ek1' && (
            <section>
              <p className="muted small">Formu doldurup indir. Öğrenci imzasını, işyeri imzasını ve kaşesini tamamladıktan sonra okunaklı PDF’yi yükle. Komisyon imzası incelemeden sonra gelir.</p>
              {toolbar('ek1', donem ? 'ek1a' : 'ek1', `${formName} Zorunlu Staj Kabul Formu`)}
              {sendMsg && <p className="small">{sendMsg}</p>}
              <PdfFormEditor kind={donem ? 'ek1a' : 'ek1'} render={render(false)} />
            </section>
          )}

          {panel === 'ek2' && form.paid && (
            <section>
              <p className="muted small">Öğrenci ve işyeri alanlarını tamamla; imzalanmış formu PDF olarak yükle. Özel bir durum varsa göndermeden önce komisyona danış.</p>
              {toolbar('ek2', 'ek2', 'EK-2 İşsizlik Fonu Katkısı Bilgi Formu')}
              {sendMsg && <p className="small">{sendMsg}</p>}
              <PdfFormEditor kind="ek2" render={render(true)} />
            </section>
          )}

          {panel === 'ek3' && (
            <section>
              <div className="pdf-toolbar flat">
                <span className="spacer" />
                <a href={OFFICIAL.excel} target="_blank" rel="noreferrer">Resmî boş şablon</a>
                <button type="button" onClick={() => downloadForm('ek3')}>Doldurulmuş Excel’i indir</button>
              </div>
              <p className="muted small">Bu satırdan Excel hazırlanır. Resmî Google Form için PDF’ye çevirmeden Excel olarak indir.</p>
              <Ek3Row form={form} endDate={endDate} set={set} />
            </section>
          )}

          {panel === 'transkript' && donem && (
            <section>
              <div className="pdf-toolbar flat">{addButton('transkript', trDoc, 'Transkripti ekle')}</div>
            </section>
          )}

          {error && <p className="error">{error}</p>}
          <div className="wiz-nav">
            <button type="button" className="secondary" onClick={() => goto(1)}>Geri</button>
            <button type="button" onClick={() => goto(3)}>Ön izlemeye geç</button>
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <section className="card preview">
            {review.map(([title, rows]) => (
              <div key={title} className="preview-sec">
                <div className="row-between">
                  <h3>{title}</h3>
                  <button type="button" className="link small" onClick={() => {
                    if (title === 'Staj') goto(1)
                    else { goto(2); setPanel(title.startsWith('Ücret') ? 'ek2' : 'ek1') }
                  }}>Düzenle</button>
                </div>
                <dl>
                  {rows.map(([k, v]) => (
                    <div key={k}><dt>{k}</dt><dd className={v ? '' : 'empty'}>{v || '—'}</dd></div>
                  ))}
                </dl>
              </div>
            ))}
            <div className="preview-sec">
              <div className="row-between">
                <h3>Belgeler</h3>
                <button type="button" className="link small" onClick={() => goto(2)}>Düzenle</button>
              </div>
              <ul className="doc-check">
                {docRows.map(({ label, doc, ok, state }) => (
                  <li key={label} className={ok ? 'ok' : 'miss'}>
                    <span className="mark">{ok ? '✓' : '✗'}</span>
                    <span>{label}</span>
                    <span className="file-name">{doc
                      ? <button type="button" className="link small" onClick={() => void download('/api/documents/' + doc.id, doc.original_name)}>{doc.original_name}</button>
                      : state}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {missing.length > 0 && (
            <div className="missing">
              <strong>Eksikler</strong>
              <ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul>
            </div>
          )}
          {error && <p className="error">{error}</p>}
          <div className="wiz-nav">
            <button type="button" className="secondary" onClick={() => goto(2)}>Geri</button>
            <button onClick={submit} disabled={busy || missing.length > 0 || !delivery || delivery.state === 'kapali'}>
              {app?.status === 'duzeltme_istendi' ? 'Düzeltilmiş başvuruyu gönder' : 'Komisyon incelemesine gönder'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

/** EK-3 Excel listesindeki öğrencinin satırı: sütunlar staj bürosunun şablonuyla aynı. */
function Ek3Row({ form, endDate, set }: {
  form: ApplicationForm
  endDate: string | null
  set: <K extends keyof ApplicationForm>(k: K, v: ApplicationForm[K]) => void
}) {
  const v = (x: unknown) => (x === null || x === undefined ? '' : String(x))
  const cell = (k: keyof ApplicationForm, props: Record<string, unknown> = {}) => (
    <input value={v(form[k])} onChange={(e) => set(k, e.target.value as never)} {...props} />
  )
  const paidOnly = (k: keyof ApplicationForm) => (form.paid ? cell(k) : <span className="muted">Ücretsiz</span>)
  const cols: [string, ReactNode][] = [
    ['Sıra No', '1'],
    ['Adı Soyadı', cell('full_name')],
    ['T.C. Kimlik No', cell('tc_no', { maxLength: 11 })],
    ['Bölümü', form.department],
    ['Öğrenci Numarası', cell('student_no')],
    ['Öğrenci Cep Tel No.', cell('phone')],
    ['Doğum Tarihi', cell('birth_date', { type: 'date' })],
    ['Cumartesi Günü Dahil - Değil', (
      <select aria-label="Cumartesi dahil" value={form.saturday_included ? 'E' : 'H'} onChange={(e) => set('saturday_included', e.target.value === 'E')}>
        <option value="H">Değil</option>
        <option value="E">Dahil</option>
      </select>
    )],
    ['Staj Başlangıç Tarihi', cell('start_date', { type: 'date' })],
    ['Staj Bitiş Tarihi', endDate ? fmtDate(endDate) : '—'],
    ['Staj Gün Sayısı', cell('work_days', { type: 'number', min: 1, max: 60, step: 0.5, readOnly: form.kind === 'yaz' })],
    ['e-posta adresi', cell('email', { type: 'email' })],
    ['Stajın Adı', `${form.kind === 'yaz' ? 'Zorunlu Yaz Stajı' : 'Dönem İçi Zorunlu Staj'} (${form.internship_no}. staj)`],
    ['Staj Yaptığı İşletme Adı', cell('company_name')],
    ['İşletme Adresi', cell('company_address')],
    ['İşletmede Çalışan Personel Sayısı', cell('company_staff_count', { type: 'number', min: 1 })],
    ['İşletmedeki İlgili Kişi Tel', cell('company_contact_phone')],
    ['İşletme Vergi Numarası', paidOnly('tax_no')],
    ['İşletme Vergi Dairesi', paidOnly('tax_office')],
    ['Banka Adı', paidOnly('bank_name')],
    ['İBAN Numarası', paidOnly('iban')],
  ]
  return (
    <div className="sheet-wrap">
      <table className="sheet">
        <thead>
          <tr><th className="rowhead" />{cols.map(([h], i) => <th key={h}>{String.fromCharCode(65 + i)}</th>)}</tr>
        </thead>
        <tbody>
          <tr><th className="rowhead">1</th>{cols.map(([h]) => <td key={h} className="sheet-head">{h}</td>)}</tr>
          <tr><th className="rowhead">2</th>{cols.map(([h, c]) => <td key={h}>{c}</td>)}</tr>
        </tbody>
      </table>
    </div>
  )
}
