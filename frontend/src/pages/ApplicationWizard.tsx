import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../App'
import { api, download, fmtDate, getToken, ApiError, type Application, type ApplicationForm, type Status } from '../api'
import { PdfFormEditor, type FieldRenderer } from '../components/PdfFormEditor'

const EMPTY: ApplicationForm = {
  full_name: '', tc_no: '', department: 'Bilgisayar Mühendisliği', student_no: '', phone: '', birth_date: '',
  email: '', internship_no: 1, kind: 'yaz', start_date: '', work_days: 20, saturday_included: false,
  weekdays: null, paid: false, company_name: '', company_address: '', company_staff_count: null,
  company_contact_phone: '', company_field: '', company_fax: null, company_sgk_no: null, company_email: null,
  engineer_info: null, abroad: false, supervisor_name: '', supervisor_title: '', supervisor_email: null,
  supervisor_phone: null, tax_no: null, tax_office: null, bank_name: null, iban: null, wage: null,
}

const COUNTED: Status[] = ['onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi', 'defter_bekleniyor',
  'defter_incelemede', 'defter_duzeltme_istendi', 'staj_onaylandi', 'aktarildi']

const REQUIRED: [keyof ApplicationForm, string][] = [
  ['full_name', 'ad soyad'], ['tc_no', 'T.C. kimlik no'], ['student_no', 'öğrenci numarası'], ['phone', 'telefon'],
  ['company_name', 'işyeri adı'], ['company_contact_phone', 'işyeri telefonu'], ['company_address', 'işyeri adresi (EK-2 / EK-3)'],
  ['supervisor_name', 'işveren/yetkili adı'],
]

type Panel = 'ek1' | 'ek2' | 'ek3' | 'transkript'
type Draft = { form: ApplicationForm; synced: boolean; at: string }

export const draftKey = (userId: number, appId: number | 'yeni') => `staj-taslak-${userId}-${appId}`

function pick(a: Application): ApplicationForm {
  const f = { ...EMPTY }
  for (const k of Object.keys(EMPTY) as (keyof ApplicationForm)[]) (f as Record<string, unknown>)[k] = a[k] ?? EMPTY[k]
  return f
}

const canSave = (f: ApplicationForm) => !!(f.birth_date && f.start_date && f.email && Number(f.work_days) > 0)

function payload(f: ApplicationForm) {
  const blank = (v: string | null) => (v === '' ? null : v)
  return {
    ...f,
    work_days: Number(f.work_days),
    company_staff_count: f.company_staff_count ? Number(f.company_staff_count) : null,
    weekdays: f.kind === 'donem_ici' ? f.weekdays : null,
    company_fax: blank(f.company_fax), company_sgk_no: blank(f.company_sgk_no), company_email: blank(f.company_email),
    engineer_info: blank(f.engineer_info), supervisor_email: blank(f.supervisor_email),
    supervisor_phone: blank(f.supervisor_phone), tax_no: blank(f.tax_no), tax_office: blank(f.tax_office),
    bank_name: blank(f.bank_name), iban: blank(f.iban), wage: blank(f.wage),
  }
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
  const [previous, setPrevious] = useState('Yok')
  const autoNo = useRef(1)
  const [saveState, setSaveState] = useState('')
  const [restored, setRestored] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showSend, setShowSend] = useState(false)
  const [sendTo, setSendTo] = useState('')
  const [sendNote, setSendNote] = useState('')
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
        setRestored(true)
      } else {
        setForm({ ...EMPTY, full_name: user?.full_name ?? '', email: user?.email ?? '', student_no: user?.student_no ?? '' })
      }
      return
    }
    api<Application>(`/api/applications/${id}`).then((a) => {
      setApp(a)
      const dr = local(a.id)
      if (dr && !dr.synced) {
        setForm({ ...EMPTY, ...dr.form })
        dirty.current = true
        setRestored(true)
      } else setForm(pick(a))
    })
  }, [id, key, user])

  useEffect(() => {
    api<Application[]>('/api/applications').then((list) => {
      const done = list.filter((o) => o.id !== Number(id) && COUNTED.includes(o.status))
      autoNo.current = Math.min(2, list.filter((o) => o.id !== Number(id) && !['taslak', 'duzeltme_istendi'].includes(o.status)).length + 1)
      setPrevious(done.length ? done.map((o) => `${o.work_days} gün (${o.kind === 'yaz' ? 'yaz' : 'dönem içi'})`).join(', ') : 'Yok')
    })
  }, [id])

  // Bitiş tarihini akademik takvim ve tatillere göre canlı hesapla
  useEffect(() => {
    if (!form?.start_date || !Number(form.work_days)) return setEndDate(null)
    const p = new URLSearchParams({ start: form.start_date, days: String(form.work_days), saturday: String(form.saturday_included) })
    if (form.kind === 'donem_ici' && form.weekdays?.length) p.set('weekdays', form.weekdays.join(','))
    api<{ end_date: string }>(`/api/calendar/end-date?${p}`).then((r) => setEndDate(r.end_date)).catch(() => setEndDate(null))
  }, [form?.start_date, form?.work_days, form?.saturday_included, form?.kind, form?.weekdays])

  const writeLocal = useCallback((f: ApplicationForm, synced: boolean) => {
    const k = key(appRef.current?.id ?? 'yeni')
    if (synced) localStorage.removeItem(k)
    else localStorage.setItem(k, JSON.stringify({ form: f, synced, at: new Date().toISOString() } satisfies Draft))
  }, [key])

  /** Taslağı sunucuya kaydeder. Doğum ve başlama tarihi yoksa yalnızca bu cihazda saklar. */
  const flush = useCallback(async (): Promise<Application | null> => {
    if (saving.current) await saving.current
    const f = formRef.current
    if (!f || !dirty.current) return appRef.current
    if (!canSave(f)) {
      setSaveState('Bu cihazda taslak olarak saklandı. Sunucuya kaydetmek için doğum tarihini ve staj başlama tarihini gir.')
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
          setSaveState(`Taslak kaydedildi (${time()})`)
          setRestored(false)
          if (!cur) navigate(`/basvuru/${a.id}/adim`, { replace: true })
        }
        return a
      } catch (e) {
        dirty.current = true
        if (mounted.current) setSaveState(`Kaydedilemedi: ${(e as ApiError).message}. Değişikliklerin bu cihazda saklı.`)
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
      dirty.current = true
      writeLocal(next, false)
      return next
    })
    setSaveState('Değişiklikler kaydediliyor…')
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
    const a = await flush()
    if (!a) return setError('Önce doğum tarihini ve staj başlama tarihini gir; taslak kaydedilince yükleyebilirsin.')
    const body = new FormData()
    body.set('file', file)
    setBusy(true)
    const res = await fetch(`/api/applications/${a.id}/documents/${kind}`, {
      method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body,
    })
    setBusy(false)
    const data = await res.json()
    if (!res.ok) return setError(typeof data.detail === 'string' ? data.detail : 'Dosya yüklenemedi')
    setApp(data)
  }

  async function downloadForm(which: 'ek1' | 'ek2' | 'ek3', blank?: string, title?: string) {
    setError('')
    const a = await flush()
    if (!a && blank) return download(`/api/forms/blank/${blank}`, `${title}.pdf`) // henüz bir şey yazılmadıysa boş form
    if (!a) return setError('İndirmek için önce doğum tarihini ve staj başlama tarihini gir.')
    const names = { ek1: a.kind === 'yaz' ? 'EK-1' : 'EK-1A', ek2: 'EK-2', ek3: 'EK-3' }
    const ext = which === 'ek3' ? 'xlsx' : 'pdf'
    await download(`/api/applications/${a.id}/forms/${which}?download=true`, `${names[which]}_${a.student_no || 'staj'}.${ext}`)
  }

  async function send(which: 'ek1' | 'ek2') {
    setSendMsg('')
    const a = await flush()
    if (!a) return setSendMsg('Göndermek için önce doğum tarihini ve staj başlama tarihini gir.')
    setBusy(true)
    try {
      await api(`/api/applications/${a.id}/forms/${which}/send`, { method: 'POST', body: JSON.stringify({ to: sendTo, note: sendNote || null }) })
      setSendMsg(`Form ${sendTo} adresine gönderildi.`)
      setShowSend(false)
    } catch (e) {
      setSendMsg((e as ApiError).message)
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    setError('')
    setBusy(true)
    try {
      const a = await flush()
      if (!a) throw new ApiError('Önce formu doldur')
      await api(`/api/applications/${a.id}/submit`, { method: 'POST' })
      navigate(`/basvuru/${a.id}`)
    } catch (err) {
      setError((err as ApiError).message)
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!confirm('Taslak silinsin mi?')) return
    dirty.current = false
    if (app) {
      await api(`/api/applications/${app.id}`, { method: 'DELETE' })
      localStorage.removeItem(key(app.id))
    }
    localStorage.removeItem(key('yeni'))
    navigate('/')
  }

  function startOver() {
    dirty.current = false
    localStorage.removeItem(key(app?.id ?? 'yeni'))
    if (app) setForm(pick(app))
    else setForm({ ...EMPTY, full_name: user?.full_name ?? '', email: user?.email ?? '', student_no: user?.student_no ?? '' })
    setRestored(false)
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
  const day = (i: number) => (
    <label className="pf-check">
      <input type="checkbox" checked={form.weekdays?.includes(i) ?? false} onChange={() => {
        const cur = form.weekdays ?? []
        set('weekdays', cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort())
      }} />
      <span>{form.weekdays?.includes(i) ? 'X' : ''}</span>
    </label>
  )
  const part = (iso: string | null, p: 'd' | 'm' | 'y') => {
    if (!iso) return ''
    const [y, m, dd] = iso.split('-')
    return p === 'd' ? dd : p === 'm' ? m : y.slice(2)
  }
  const kindLabel = form.kind === 'yaz' ? 'yaz' : 'dönem içi'

  const render = (onEk2: boolean): FieldRenderer => (k) => {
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
              onChange={(e) => set('work_days', e.target.value as never)} title="İş günü sayısı" />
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
  const ek3Done = !!(form.company_staff_count && form.company_address && form.company_contact_phone)
  const emptyFields = REQUIRED.filter(([k]) => !form[k]).map(([, l]) => l)
  const infoMissing = [
    !form.birth_date && 'doğum tarihi',
    !form.start_date && 'staj başlama tarihi',
    ...emptyFields,
    form.paid && !ek2Info && 'firma vergi no, vergi dairesi, banka ve IBAN',
    donem && (form.weekdays?.length ?? 0) < 3 && 'en az 3 çalışma günü',
  ].filter(Boolean) as string[]
  const docsMissing = [
    !ek1Doc && `İmzalı ve kaşeli ${formName}`,
    form.paid && !ek2Doc && 'Öğrenci ve firma imzalı EK-2',
    donem && !trDoc && 'Transkript',
  ].filter(Boolean) as string[]
  const missing = [
    infoMissing.length > 0 && `Bilgiler: ${infoMissing.join(', ')}`,
    ...docsMissing.map((d) => `Belge: ${d}`),
  ].filter(Boolean) as string[]

  const tabs: { k: Panel; title: string; sub: string; state: string; ok: boolean }[] = [
    { k: 'ek1', title: `${formName} Staj Kabul Formu`, sub: 'Bilgilerinle dolu gelir · indir, imzalat, ekle',
      state: ek1Doc ? 'Eklendi' : 'Eklenmedi', ok: !!ek1Doc },
    ...(form.paid ? [{ k: 'ek2' as Panel, title: 'EK-2 İşsizlik Fonu Bilgi Formu', sub: 'Ücretli stajda · indir, imzalat, ekle',
      state: ek2Doc ? 'Eklendi' : 'Eklenmedi', ok: !!ek2Doc }] : []),
    { k: 'ek3', title: 'EK-3 Staj bürosu listesi', sub: 'Bilgilerinden otomatik oluşur',
      state: ek3Done ? 'Hazır' : 'Eksik bilgi var', ok: ek3Done },
    ...(donem ? [{ k: 'transkript' as Panel, title: 'Transkript', sub: "Dönem içi stajda · OBS'den alınır",
      state: trDoc ? 'Eklendi' : 'Eklenmedi', ok: !!trDoc }] : []),
  ]

  const addButton = (kind: 'ek1' | 'ek2' | 'transkript', doc: typeof ek1Doc, label = 'Formu ekle') => (
    <div className="add-file">
      <label className={`button ${doc ? 'secondary' : ''}`}>
        {doc ? 'Değiştir' : label}
        <input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy} hidden
          onChange={(e) => e.target.files?.[0] && upload(kind, e.target.files[0])} />
      </label>
      {doc ? <span className="ok small">✓ {doc.original_name}</span> : <span className="small muted">PDF, PNG ya da JPG, en fazla 15 MB</span>}
    </div>
  )

  const uploadBox = (kind: 'ek1' | 'ek2', label: string, doc = kind === 'ek1' ? ek1Doc : ek2Doc) => (
    <div className="card upload-card">
      <strong>{label}</strong>
      <p className="small muted">
        Islak imza ve ıslak kaşe atıldıktan sonra tarayıp ekle; fotoğraftan yapıştırılmış imza kabul edilmez. Formu
        kendin (elle ya da başka yerde) doldurduysan onu da buradan ekleyebilirsin.
      </p>
      {addButton(kind, doc)}
    </div>
  )

  const toolbar = (which: 'ek1' | 'ek2', blank: string, title: string) => (
    <div className="pdf-toolbar">
      <span className="small muted">Bilgilerin forma yazıldı; istersen PDF'in üzerinde düzeltebilirsin.</span>
      <span className="spacer" />
      <button type="button" onClick={() => downloadForm(which, blank, title)}>PDF indir</button>
      <button type="button" className="secondary" onClick={() => {
        setSendTo(form.supervisor_email || form.company_email || '')
        setShowSend(!showSend)
      }}>İşyerine e-postayla gönder</button>
    </div>
  )

  const sendBox = (which: 'ek1' | 'ek2') => showSend && (
    <div className="send-box">
      <label>
        Alıcı e-posta (işyeri yetkilisi)
        <input type="email" value={sendTo} onChange={(e) => setSendTo(e.target.value)} />
      </label>
      <label>
        Not (isteğe bağlı)
        <textarea rows={2} value={sendNote} onChange={(e) => setSendNote(e.target.value)}
          placeholder="İmzalayıp kaşeledikten sonra bana geri gönderebilir misiniz?" />
      </label>
      <button type="button" disabled={busy || !sendTo} onClick={() => send(which)}>Gönder</button>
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
  const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']

  const goto = (n: 1 | 2 | 3) => {
    setStep(n)
    setShowSend(false)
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
  const docRows: [string, typeof ek1Doc, boolean][] = [
    [`İmzalı ${formName} Staj Kabul Formu`, ek1Doc, true],
    ...(form.paid ? [['İmzalı EK-2 İşsizlik Fonu Bilgi Formu', ek2Doc, true] as [string, typeof ek1Doc, boolean]] : []),
    ['EK-3 Staj bürosu listesi (otomatik)', undefined, false],
    ...(donem ? [['Transkript', trDoc, true] as [string, typeof ek1Doc, boolean]] : []),
  ]

  const STEP_NAMES = ['Başvuru bilgileri', 'Belgeler', 'Kontrol et ve gönder']

  return (
    <div className="wizard">
      <div className="row-between">
        <h1>{app?.status === 'duzeltme_istendi' ? 'Başvuruyu düzelt' : 'Staj başvurusu'}</h1>
        <span className={`save-state ${saveState.startsWith('Kaydedilemedi') ? 'error' : ''}`}>{saveState}</span>
      </div>
      {app?.commission_note && app.status === 'duzeltme_istendi' && <p className="note">Hocanın notu: {app.commission_note}</p>}
      {restored && (
        <p className="info">
          Kaldığın yerden devam ediyorsun: son taslağın geri yüklendi.{' '}
          <button type="button" className="link" onClick={startOver}>Taslağı at, baştan başla</button>
        </p>
      )}

      <ol className="wiz-steps">
        {STEP_NAMES.map((n, i) => (
          <li key={n} className={step === i + 1 ? 'current' : step > i + 1 ? 'done' : ''}>
            <button type="button" onClick={() => goto((i + 1) as 1 | 2 | 3)}>
              <span className="dot">{step > i + 1 ? '✓' : i + 1}</span> {n}
            </button>
          </li>
        ))}
      </ol>

      {step === 1 && (
        <form className="card gform" onSubmit={(e) => { e.preventDefault(); goto(2) }}>
          <p className="muted">
            Staj kabul formundaki bilgileri doldur. Bunlarla EK-1/EK-1A{form.paid ? ', EK-2' : ''} ve EK-3 senin için
            hazırlanır. Yazdıkların taslak olarak kendiliğinden kaydedilir. <span className="req">*</span> zorunlu.
          </p>
          <fieldset>
            <legend>Staj</legend>
            <div className="seg" role="group" aria-label="Staj türü">
              <button type="button" className={!donem ? 'on' : ''} onClick={() => set('kind', 'yaz')}>Yaz / ara dönem stajı (EK-1)</button>
              <button type="button" className={donem ? 'on' : ''} onClick={() => set('kind', 'donem_ici')}>Dönem içi staj (EK-1A)</button>
            </div>
            <div className="cols">
              {field('start_date', 'Başlama tarihi (pazartesi)', { type: 'date', required: true })}
              {field('work_days', 'Staj gün sayısı (iş günü)', { type: 'number', min: 1, max: 60, step: 0.5, required: true })}
              {yesNo('saturday_included', 'Cumartesi günü çalışılıyor mu?')}
              {yesNo('paid', 'Ücret alıyor musun?')}
              {yesNo('abroad', 'Yurt dışı stajı mı?')}
              <label>
                Bitiş tarihi
                <input value={endDate ? d(endDate) : ''} readOnly placeholder="Otomatik hesaplanır" className="readonly" />
              </label>
            </div>
            {donem && (
              <div className="weekdays">
                Çalışılacak günler (en az 3, devam zorunluluğu olan dersin olmadığı günler):
                {DAYS.map((g, i) => (
                  <label key={g} className="inline">
                    <input type="checkbox" checked={form.weekdays?.includes(i) ?? false} onChange={() => {
                      const cur = form.weekdays ?? []
                      set('weekdays', cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort())
                    }} /> {g}
                  </label>
                ))}
              </div>
            )}
            <p className="small muted">Bitiş tarihi resmi tatillere ve akademik takvime göre hesaplanır.</p>
          </fieldset>
          <fieldset>
            <legend>Öğrencinin</legend>
            <div className="cols">
              {field('full_name', 'Adı soyadı', { required: true })}
              {field('tc_no', 'T.C. kimlik no', { required: true, inputMode: 'numeric', maxLength: 11 })}
              {field('student_no', 'Öğrenci numarası', { required: true })}
              {field('birth_date', 'Doğum tarihi', { type: 'date', required: true })}
              {field('email', 'E-posta', { type: 'email', required: true })}
              {field('phone', 'Cep telefonu', { required: true, placeholder: '05xx xxx xx xx' })}
            </div>
          </fieldset>
          <fieldset>
            <legend>Staj yapılan yerin</legend>
            <div className="cols">
              {field('company_name', 'Adı', { required: true })}
              {field('company_sgk_no', 'İşyeri SGK sicil no')}
              {field('company_field', 'Faaliyet alanı')}
              {field('company_contact_phone', 'Telefon', { required: true })}
              {field('company_fax', 'Faks')}
              {field('company_email', 'E-posta', { type: 'email' })}
              {field('company_staff_count', 'Çalışan sayısı', { type: 'number', min: 1 })}
              {field('engineer_info', 'Mühendis sayısı (alanı ile)', { placeholder: 'ör. 3 bilgisayar mühendisi' })}
            </div>
            {field('company_address', 'Adres', { required: true })}
          </fieldset>
          <fieldset>
            <legend>İşveren veya yetkilinin</legend>
            <div className="cols">
              {field('supervisor_name', 'Adı soyadı', { required: true })}
              {field('supervisor_title', 'Görev unvanı')}
              {field('supervisor_email', 'E-posta', { type: 'email' })}
              {field('supervisor_phone', 'Telefon')}
            </div>
          </fieldset>
          {form.paid && (
            <fieldset>
              <legend>Ücretli staj: firma bilgileri (EK-2)</legend>
              <div className="cols">
                {field('tax_no', 'Firma vergi no', { required: true })}
                {field('tax_office', 'Vergi dairesi', { required: true })}
                {field('bank_name', 'Firma banka / şube adı', { required: true })}
                {field('iban', 'Firma IBAN', { required: true, placeholder: 'TR..' })}
                {field('wage', 'Stajyere ödenecek ücret (TL)', { inputMode: 'decimal' })}
              </div>
            </fieldset>
          )}
          <div className="wiz-nav">
            <span />
            <button type="submit">Devam: belgeler →</button>
          </div>
        </form>
      )}

      {step === 2 && (
        <>
          <p className="muted">
            Bilgilerin aşağıdaki resmi formlara yazıldı. Formu indir ya da işyerine e-postayla gönder, ıslak imza ve
            kaşeyle imzalat, tarayıp <strong>Formu ekle</strong> ile ekle. Formu kendin doldurduysan doğrudan ekleyebilirsin.
          </p>
          <div className="doc-cards">
            {tabs.map((t) => (
              <button key={t.k} type="button" className={`doc-card ${panel === t.k ? 'open' : ''}`}
                onClick={() => { setPanel(t.k); setShowSend(false); setSendMsg('') }}>
                <strong>{t.title}</strong>
                <span className="small muted">{t.sub}</span>
                <span className={`pill ${t.ok ? 'pill-ok' : 'pill-wait'}`}>{t.state}</span>
              </button>
            ))}
          </div>

          {panel === 'ek1' && (
            <section>
              {uploadBox('ek1', `İmzalı ve kaşeli ${formName} formunu ekle`)}
              {toolbar('ek1', donem ? 'ek1a' : 'ek1', `${formName} Zorunlu Staj Kabul Formu`)}
              {sendBox('ek1')}
              {sendMsg && <p className="small">{sendMsg}</p>}
              <PdfFormEditor kind={donem ? 'ek1a' : 'ek1'} render={render(false)} />
            </section>
          )}

          {panel === 'ek2' && form.paid && (
            <section>
              {uploadBox('ek2', 'Öğrenci ve firma imzalı EK-2 formunu ekle')}
              {toolbar('ek2', 'ek2', 'EK-2 İşsizlik Fonu Katkısı Bilgi Formu')}
              {sendBox('ek2')}
              {sendMsg && <p className="small">{sendMsg}</p>}
              <PdfFormEditor kind="ek2" render={render(true)} />
            </section>
          )}

          {panel === 'ek3' && (
            <section className="card">
              <div className="row-between">
                <h3>EK-3 Staj bürosu listesi</h3>
                <button type="button" onClick={() => downloadForm('ek3')}>Excel indir</button>
              </div>
              <p className="small muted">
                Staj bürosunun Excel listesindeki senin satırın; bilgilerinden otomatik oluşur, bir şey eklemen gerekmez.
                Hata görürsen hücreden düzeltebilirsin. Tüm sütunlar için tabloyu sağa kaydır.
              </p>
              <Ek3Row form={form} endDate={endDate} set={set} />
            </section>
          )}

          {panel === 'transkript' && donem && (
            <section className="card">
              <h3>Transkript</h3>
              <p className="small muted">
                Dönem içi stajda, staj günlerinde devam zorunluluğu olan dersin olmadığını göstermek için OBS'den alınan
                e-imzalı ya da ıslak imzalı transkripti ekle.
              </p>
              {addButton('transkript', trDoc, 'Transkripti ekle')}
            </section>
          )}

          {error && <p className="error">{error}</p>}
          <div className="wiz-nav">
            <button type="button" className="secondary" onClick={() => goto(1)}>← Bilgiler</button>
            <button type="button" onClick={() => goto(3)}>Tamamla →</button>
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <section className="card preview">
            <h2>Başvurunun önizlemesi</h2>
            <p className="small muted">Göndermeden önce her şeyi kontrol et. Düzeltmek için ilgili bölümün yanındaki <em>Düzenle</em>'ye bas.</p>
            {review.map(([title, rows]) => (
              <div key={title} className="preview-sec">
                <div className="row-between">
                  <h3>{title}</h3>
                  <button type="button" className="link small" onClick={() => goto(1)}>Düzenle</button>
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
                {docRows.map(([label, doc, needs]) => (
                  <li key={label} className={!needs || doc ? 'ok' : 'miss'}>
                    <span className="mark">{!needs || doc ? '✓' : '✗'}</span>
                    <span>{label}</span>
                    <span className="small muted">{needs ? (doc ? doc.original_name : 'Eklenmedi') : 'Bilgilerinden hazırlanır'}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <div className="card submit-card">
            {missing.length > 0 ? (
              <>
                <p><strong>Göndermeden önce şunları tamamla:</strong></p>
                <ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul>
              </>
            ) : (
              <p className="ok">Her şey tamam. Gönderdiğinde başvurun doğrudan hocanın incelemesine düşer.</p>
            )}
            {error && <p className="error">{error}</p>}
            <div className="wiz-nav">
              <div className="row">
                <button type="button" className="secondary" onClick={() => goto(2)}>← Belgeler</button>
                {(!app || app.status === 'taslak') && <button type="button" className="link" onClick={remove}>Taslağı sil</button>}
              </div>
              <button onClick={submit} disabled={busy || missing.length > 0}>
                {app?.status === 'duzeltme_istendi' ? 'Düzeltilmiş başvuruyu gönder' : 'Başvuruyu gönder'}
              </button>
            </div>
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
      <select value={form.saturday_included ? 'E' : 'H'} onChange={(e) => set('saturday_included', e.target.value === 'E')}>
        <option value="H">Değil</option>
        <option value="E">Dahil</option>
      </select>
    )],
    ['Staj Başlangıç Tarihi', cell('start_date', { type: 'date' })],
    ['Staj Bitiş Tarihi', endDate ? fmtDate(endDate) : '—'],
    ['Staj Gün Sayısı', cell('work_days', { type: 'number', min: 1, max: 60, step: 0.5 })],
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
