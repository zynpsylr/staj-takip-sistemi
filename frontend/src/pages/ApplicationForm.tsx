import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../App'
import { api, fmtDate, getToken, type Application, type ApplicationForm } from '../api'

const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt']

const EMPTY: ApplicationForm = {
  full_name: '', tc_no: '', department: 'Bilgisayar Mühendisliği', student_no: '', phone: '', birth_date: '',
  email: '', internship_no: 1, kind: 'yaz', start_date: '', work_days: 20, saturday_included: false,
  weekdays: null, paid: false, company_name: '', company_address: '', company_staff_count: null,
  company_contact_phone: '', company_field: '', supervisor_name: '', supervisor_title: '',
  tax_no: null, tax_office: null, bank_name: null, iban: null,
}

export default function ApplicationFormPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState<ApplicationForm>({
    ...EMPTY, full_name: user?.full_name ?? '', email: user?.email ?? '', student_no: user?.student_no ?? '',
  })
  const [ek1, setEk1] = useState<File | null>(null)
  const [ek2, setEk2] = useState<File | null>(null)
  const [endDate, setEndDate] = useState<string | null>(null)
  const [earliest, setEarliest] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!id) return
    api<Application>(`/api/applications/${id}`).then((a) => {
      const f = { ...EMPTY }
      for (const k of Object.keys(EMPTY) as (keyof ApplicationForm)[]) (f as Record<string, unknown>)[k] = a[k]
      setForm(f)
      setNote(a.commission_note)
    })
  }, [id])

  // Bitiş tarihini akademik takvim ve tatillere göre canlı hesapla
  useEffect(() => {
    if (!form.start_date || !form.work_days) return setEndDate(null)
    const p = new URLSearchParams({ start: form.start_date, days: String(form.work_days), saturday: String(form.saturday_included) })
    if (form.kind === 'donem_ici' && form.weekdays?.length) p.set('weekdays', form.weekdays.join(','))
    api<{ end_date: string; earliest_summer_start: string | null }>(`/api/calendar/end-date?${p}`)
      .then((r) => {
        setEndDate(r.end_date)
        setEarliest(r.earliest_summer_start)
      })
      .catch(() => setEndDate(null))
  }, [form.start_date, form.work_days, form.saturday_included, form.kind, form.weekdays])

  const set = <K extends keyof ApplicationForm>(k: K, v: ApplicationForm[K]) => setForm((f) => ({ ...f, [k]: v }))
  const text = (k: keyof ApplicationForm, label: string, props: Record<string, unknown> = {}) => (
    <label>
      {label}
      <input value={(form[k] as string | number | null) ?? ''} onChange={(e) => set(k, e.target.value as never)} {...props} />
    </label>
  )

  function toggleDay(d: number) {
    const cur = form.weekdays ?? []
    set('weekdays', cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort())
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!id && !ek1) return setError('İmzalı ve kaşeli EK-1 formunu yükleyin')
    if (form.paid && !id && !ek2) return setError('Ücretli stajda EK-2 formu da yüklenmeli')
    const body = new FormData()
    const payload = {
      ...form,
      work_days: Number(form.work_days),
      company_staff_count: form.company_staff_count ? Number(form.company_staff_count) : null,
      weekdays: form.kind === 'donem_ici' ? form.weekdays : null,
    }
    body.set('data', JSON.stringify(payload))
    if (ek1) body.set('ek1', ek1)
    if (ek2) body.set('ek2', ek2)
    setBusy(true)
    const res = await fetch(id ? `/api/applications/${id}` : '/api/applications', {
      method: id ? 'PUT' : 'POST',
      headers: { Authorization: `Bearer ${getToken()}` },
      body,
    })
    setBusy(false)
    const data = await res.json()
    if (!res.ok) {
      const d = data.detail
      return setError(Array.isArray(d) ? d.map((x: { loc: string[]; msg: string }) => `${x.loc.at(-1)}: ${x.msg}`).join('\n') : d)
    }
    navigate(`/basvuru/${data.id}`)
  }

  return (
    <form className="card wide" onSubmit={submit}>
      <h1>{id ? 'Başvuruyu düzelt' : 'Yeni staj başvurusu'}</h1>
      {note && <p className="note">Komisyon notu: {note}</p>}
      <p className="muted">
        Bilgiler staj bürosuna giden EK-3 listesine otomatik aktarılır; ayrıca Excel doldurmana gerek yok.
      </p>

      <fieldset>
        <legend>Öğrenci bilgileri</legend>
        <div className="cols">
          {text('full_name', 'Ad soyad', { required: true })}
          {text('tc_no', 'T.C. kimlik no', { required: true, inputMode: 'numeric', maxLength: 11 })}
          {text('student_no', 'Öğrenci numarası', { required: true })}
          {text('birth_date', 'Doğum tarihi', { type: 'date', required: true })}
          {text('phone', 'Cep telefonu', { required: true, placeholder: '05xx xxx xx xx' })}
          {text('email', 'E-posta (işe giriş bildirgesi için)', { type: 'email', required: true })}
        </div>
      </fieldset>

      <fieldset>
        <legend>Staj bilgileri</legend>
        <div className="cols">
          <label>
            Kaçıncı staj
            <select value={form.internship_no} onChange={(e) => set('internship_no', Number(e.target.value))}>
              <option value={1}>1. staj</option>
              <option value={2}>2. staj</option>
            </select>
          </label>
          <label>
            Staj türü
            <select value={form.kind} onChange={(e) => set('kind', e.target.value as ApplicationForm['kind'])}>
              <option value="yaz">Yaz dönemi (EK-1)</option>
              <option value="donem_ici">Dönem içi (EK-1A)</option>
            </select>
          </label>
          {text('start_date', 'Başlangıç tarihi (pazartesi)', { type: 'date', required: true })}
          {text('work_days', 'İş günü sayısı', { type: 'number', min: 1, max: 60, step: 0.5, required: true })}
        </div>
        <label className="inline">
          <input type="checkbox" checked={form.saturday_included} onChange={(e) => set('saturday_included', e.target.checked)} />
          Firma cumartesi çalışıyor, cumartesi dahil
        </label>
        {form.kind === 'donem_ici' && (
          <div className="weekdays">
            Çalışılacak günler (en az 3, zorunlu dersi olmayan günler):
            {DAYS.map((d, i) => (
              <label key={d} className="inline">
                <input type="checkbox" checked={form.weekdays?.includes(i) ?? false} onChange={() => toggleDay(i)} /> {d}
              </label>
            ))}
          </div>
        )}
        {endDate && (
          <p className="info">
            Resmi tatiller ve akademik takvime göre hesaplanan bitiş tarihi: <strong>{fmtDate(endDate)}</strong>
            {form.kind === 'yaz' && earliest && <> · Bu yıl en erken yaz stajı başlangıcı: {fmtDate(earliest)}</>}
          </p>
        )}
        <label className="inline">
          <input type="checkbox" checked={form.paid} onChange={(e) => set('paid', e.target.checked)} />
          Ücretli staj (EK-2 gerekir)
        </label>
      </fieldset>

      <fieldset>
        <legend>İşletme bilgileri</legend>
        <div className="cols">
          {text('company_name', 'İşletme adı', { required: true })}
          {text('company_contact_phone', 'İlgili kişi telefonu', { required: true })}
          {text('company_field', 'Faaliyet alanı (yazılım / donanım)', { required: true })}
          {text('company_staff_count', 'Çalışan personel sayısı', { type: 'number', min: 1 })}
          {text('supervisor_name', 'Sorumlu mühendis', { required: true })}
          {text('supervisor_title', 'Unvanı', { placeholder: 'Bilgisayar Mühendisi' })}
        </div>
        <label>
          İşletme adresi
          <textarea value={form.company_address} onChange={(e) => set('company_address', e.target.value)} required />
        </label>
        {form.paid && (
          <div className="cols">
            {text('tax_no', 'Vergi numarası', { required: true })}
            {text('tax_office', 'Vergi dairesi', { required: true })}
            {text('bank_name', 'Banka adı', { required: true })}
            {text('iban', 'IBAN', { required: true, placeholder: 'TR..' })}
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend>Belgeler</legend>
        <p className="muted small">
          Islak imzalı ve ıslak kaşeli formu okunaklı biçimde tara (PDF, PNG veya JPG, en fazla 15 MB).
          {id && ' Değiştirmek istemediğin belgeyi boş bırakabilirsin.'}
        </p>
        <label>
          EK-1 / EK-1A Zorunlu Staj Kabul Formu
          <input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => setEk1(e.target.files?.[0] ?? null)} />
        </label>
        {form.paid && (
          <label>
            EK-2 Staj Ücretlerine İşsizlik Fonu Katkısı Bilgi Formu
            <input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => setEk2(e.target.files?.[0] ?? null)} />
          </label>
        )}
      </fieldset>

      {error && <p className="error">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Gönderiliyor…' : id ? 'Düzeltip yeniden gönder' : 'Başvuruyu gönder'}</button>
    </form>
  )
}
