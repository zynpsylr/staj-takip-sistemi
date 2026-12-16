import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../App'
import { api, fmtDate, getToken, ApiError, type Application, type ApplicationForm } from '../api'
import { OfficialFormPanel } from '../components/OfficialForm'

const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt']

const EMPTY: ApplicationForm = {
  full_name: '', tc_no: '', department: 'Bilgisayar Mühendisliği', student_no: '', phone: '', birth_date: '',
  email: '', internship_no: 1, kind: 'yaz', start_date: '', work_days: 20, saturday_included: false,
  weekdays: null, paid: false, company_name: '', company_address: '', company_staff_count: null,
  company_contact_phone: '', company_field: '', company_fax: null, company_email: null, engineer_info: null,
  abroad: false, supervisor_name: '', supervisor_title: '', supervisor_email: null, supervisor_phone: null,
  tax_no: null, tax_office: null, bank_name: null, iban: null, wage: null,
}

type Panel = 'ek1' | 'ek2' | 'ek3' | 'transkript' | null

function pick(a: Application): ApplicationForm {
  const f = { ...EMPTY }
  for (const k of Object.keys(EMPTY) as (keyof ApplicationForm)[]) (f as Record<string, unknown>)[k] = a[k]
  return f
}

/**
 * Başvuru sihirbazı: bilgilendirme → belgeler (EK-1 doldur/yazdır/imzalat/yükle,
 * EK-2 ve EK-3 çevrim içi) → gönder. Başvuru gönderilene kadar taslak olarak saklanır.
 */
export default function ApplicationWizard() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [app, setApp] = useState<Application | null>(null)
  const [form, setForm] = useState<ApplicationForm>({
    ...EMPTY, full_name: user?.full_name ?? '', email: user?.email ?? '', student_no: user?.student_no ?? '',
  })
  const [panel, setPanel] = useState<Panel>(id ? null : 'ek1')
  const [endDate, setEndDate] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!id) return
    api<Application>(`/api/applications/${id}`).then((a) => {
      setApp(a)
      setForm(pick(a))
    })
  }, [id])

  // Bitiş tarihini akademik takvim ve tatillere göre canlı hesapla
  useEffect(() => {
    if (!form.start_date || !form.work_days) return setEndDate(null)
    const p = new URLSearchParams({ start: form.start_date, days: String(form.work_days), saturday: String(form.saturday_included) })
    if (form.kind === 'donem_ici' && form.weekdays?.length) p.set('weekdays', form.weekdays.join(','))
    api<{ end_date: string }>(`/api/calendar/end-date?${p}`).then((r) => setEndDate(r.end_date)).catch(() => setEndDate(null))
  }, [form.start_date, form.work_days, form.saturday_included, form.kind, form.weekdays])

  const set = <K extends keyof ApplicationForm>(k: K, v: ApplicationForm[K]) => setForm((f) => ({ ...f, [k]: v }))
  const text = (k: keyof ApplicationForm, label: string, props: Record<string, unknown> = {}) => (
    <label>
      {label}
      <input value={(form[k] as string | number | null) ?? ''} onChange={(e) => set(k, e.target.value as never)} {...props} />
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

  function toggleDay(d: number) {
    const cur = form.weekdays ?? []
    set('weekdays', cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort())
  }

  async function save(e?: FormEvent, next: Panel = null) {
    e?.preventDefault()
    setError('')
    setSaved('')
    const payload = {
      ...form,
      work_days: Number(form.work_days),
      company_staff_count: form.company_staff_count ? Number(form.company_staff_count) : null,
      weekdays: form.kind === 'donem_ici' ? form.weekdays : null,
    }
    setBusy(true)
    try {
      const a = await api<Application>(app ? `/api/applications/${app.id}` : '/api/applications', {
        method: app ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      })
      setApp(a)
      setForm(pick(a))
      setSaved('Kaydedildi, resmi form güncellendi.')
      setVersion((v) => v + 1)
      setPanel(next)
      if (!id) navigate(`/basvuru/${a.id}/adim`, { replace: true })
    } catch (err) {
      setError((err as ApiError).message)
    } finally {
      setBusy(false)
    }
  }

  async function upload(kind: 'ek1' | 'ek2' | 'transkript', file: File) {
    if (!app) return
    setError('')
    const body = new FormData()
    body.set('file', file)
    setBusy(true)
    const res = await fetch(`/api/applications/${app.id}/documents/${kind}`, {
      method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body,
    })
    setBusy(false)
    const data = await res.json()
    if (!res.ok) return setError(typeof data.detail === 'string' ? data.detail : 'Dosya yüklenemedi')
    setApp(data)
  }

  async function submit() {
    if (!app) return
    setError('')
    setBusy(true)
    try {
      await api(`/api/applications/${app.id}/submit`, { method: 'POST' })
      navigate(`/basvuru/${app.id}`)
    } catch (err) {
      setError((err as ApiError).message)
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!app || !confirm('Taslak silinsin mi?')) return
    await api(`/api/applications/${app.id}`, { method: 'DELETE' })
    navigate('/')
  }

  if (app && !['taslak', 'duzeltme_istendi'].includes(app.status))
    return (
      <div className="card wide">
        <p>Bu başvuru gönderildi, artık değiştirilemez.</p>
        <Link to={`/basvuru/${app.id}`}>Başvuruya git</Link>
      </div>
    )

  const ek1Doc = app?.documents.find((d) => d.kind === 'ek1' && d.active)
  const ek2Doc = app?.documents.find((d) => d.kind === 'ek2' && d.active)
  const trDoc = app?.documents.find((d) => d.kind === 'transkript' && d.active)
  const ek2Filled = !!(app?.tax_no && app.tax_office && app.bank_name && app.iban)
  const ek3Done = !!(app?.company_staff_count && app.company_address && app.company_contact_phone)
  const donem = app?.kind === 'donem_ici'
  const formName = form.kind === 'donem_ici' ? 'EK-1A' : 'EK-1'
  const missing = [
    !app && `${formName} formunu doldur`,
    app && !ek1Doc && `İmzalı ve kaşeli ${formName} taramasını yükle`,
    app?.paid && !ek2Filled && 'EK-2 bilgilerini gir',
    app?.paid && !ek2Doc && 'Öğrenci ve firma imzalı EK-2 taramasını yükle',
    app && !ek3Done && 'EK-3 satırını tamamla',
    donem && !trDoc && 'Transkripti yükle',
  ].filter(Boolean) as string[]

  return (
    <div className="wizard">
      <h1>{app?.status === 'duzeltme_istendi' ? 'Başvuruyu düzelt' : 'Staj başvurusu'}</h1>
      {app?.commission_note && app.status === 'duzeltme_istendi' && (
        <p className="note">Komisyon notu: {app.commission_note}</p>
      )}

      <section className="card info-box">
        <h2>1. Başvurmadan önce</h2>
        <ol>
          <li><strong>{formName} Zorunlu Staj Kabul Formu</strong>nu burada doldur; bilgilerin resmi formun üzerine yazılır. İstersen boş resmi formu indirip kendin de doldurabilirsin.</li>
          <li>Formu indir ya da doğrudan <strong>staj yerine e-postayla gönder</strong>. İşyeri kendi bölümünü <strong>imzalayıp kaşeler</strong>, sen de öğrenci onayı bölümünü imzalarsın.</li>
          <li>İmzalı formu <strong>tarat</strong> (PDF ya da fotoğraf) ve buraya yükle.</li>
          <li>Ücretli stajsan <strong>EK-2 İşsizlik Fonu Katkısı Bilgi Formu</strong>nu da aynı şekilde doldur, sen ve firma imzalayın, taratıp yükle.</li>
          <li><strong>EK-3</strong> staj bürosu listesi herkes için gereklidir; senin bilgilerinden otomatik oluşur, sadece kontrol et.</li>
          <li>Dönem içi stajda OBS'den aldığın <strong>e-imzalı ya da ıslak imzalı transkripti</strong> yükle (devam zorunluluğu olmadığını göstermek için).</li>
          <li>Başvuruyu gönder. Komisyon inceler, onaylarsa staj bürosuna iletir.</li>
        </ol>
        <p className="small muted">
          Form staj başlangıcından en az 20 gün önce teslim edilmelidir. Ayrıntılar için <Link to="/bilgi">Staj hakkında</Link> sayfasına bak.
        </p>
      </section>

      <h2>2. Belgeler</h2>
      <div className="doc-cards">
        <button type="button" className={`doc-card ${panel === 'ek1' ? 'open' : ''}`} onClick={() => setPanel(panel === 'ek1' ? null : 'ek1')}>
          <strong>{formName} Staj Kabul Formu</strong>
          <span className="small muted">Doldur, işyerine imzalat, taratıp yükle</span>
          <span className={`pill ${ek1Doc ? 'pill-ok' : app ? 'pill-wait' : ''}`}>
            {ek1Doc ? 'İmzalı form yüklendi' : app ? 'Dolduruldu, imzalı tarama bekleniyor' : 'Doldurulmadı'}
          </span>
        </button>
        <button type="button" className={`doc-card ${panel === 'ek2' ? 'open' : ''}`} disabled={!app}
          onClick={() => setPanel(panel === 'ek2' ? null : 'ek2')}>
          <strong>EK-2 İşsizlik Fonu Bilgi Formu</strong>
          <span className="small muted">Ücretli stajda zorunlu · doldur, imzalat, yükle</span>
          <span className={`pill ${ek2Doc ? 'pill-ok' : ek2Filled ? 'pill-wait' : ''}`}>
            {!form.paid ? (ek2Doc ? 'Yüklendi (isteğe bağlı)' : 'İsteğe bağlı') : ek2Doc ? 'İmzalı form yüklendi' : ek2Filled ? 'Dolduruldu, imzalı tarama bekleniyor' : 'Doldurulmadı'}
          </span>
        </button>
        <button type="button" className={`doc-card ${panel === 'ek3' ? 'open' : ''}`} disabled={!app}
          onClick={() => setPanel(panel === 'ek3' ? null : 'ek3')}>
          <strong>EK-3 Staj bürosu listesi</strong>
          <span className="small muted">Otomatik oluşur · kontrol et</span>
          <span className={`pill ${ek3Done ? 'pill-ok' : ''}`}>{ek3Done ? 'Tamam' : 'Eksik bilgi var'}</span>
        </button>
        {form.kind === 'donem_ici' && (
          <button type="button" className={`doc-card ${panel === 'transkript' ? 'open' : ''}`} disabled={!app}
            onClick={() => setPanel(panel === 'transkript' ? null : 'transkript')}>
            <strong>Transkript</strong>
            <span className="small muted">Dönem içi stajda · OBS'den, e-imzalı ya da ıslak imzalı</span>
            <span className={`pill ${trDoc ? 'pill-ok' : ''}`}>{trDoc ? 'Yüklendi' : 'Yüklenmedi'}</span>
          </button>
        )}
      </div>

      {panel === 'ek1' && (
        <div className="form-split">
        <form className="card" onSubmit={(e) => save(e, 'ek1')}>
          <h3>{formName} Zorunlu Staj Kabul Formu</h3>
          <p className="small muted">
            Alanlar resmi formdaki ({form.kind === 'donem_ici' ? 'KDYS.FR.0297' : 'KDYS.FR.0296'}) sırayla aynıdır. Kaydedince sağdaki resmi form senin bilgilerinle dolar.
          </p>
          <fieldset>
            <legend>Öğrencinin</legend>
            <div className="cols">
              {text('tc_no', 'T.C. kimlik no', { required: true, inputMode: 'numeric', maxLength: 11 })}
              {text('full_name', 'Adı soyadı', { required: true })}
              {text('birth_date', 'Doğum tarihi', { type: 'date', required: true })}
              {text('student_no', 'Öğrenci numarası', { required: true })}
              {text('email', 'E-posta', { type: 'email', required: true })}
              {text('phone', 'Telefon', { required: true, placeholder: '05xx xxx xx xx' })}
            </div>
          </fieldset>
          <fieldset>
            <legend>Staj yapılan yerin</legend>
            <div className="cols">
              {text('company_name', 'Adı', { required: true })}
              {text('company_field', 'Faaliyet alanı')}
              {text('company_contact_phone', 'Telefon', { required: true })}
              {text('company_fax', 'Faks')}
              {text('company_email', 'E-posta', { type: 'email' })}
              {text('company_staff_count', 'Çalışan sayısı', { type: 'number', min: 1 })}
              {text('engineer_info', 'Mühendis sayısı (alanı ile)', { placeholder: 'ör. 3 bilgisayar mühendisi' })}
              {yesNo('abroad', 'Yurt dışı stajı mı?')}
            </div>
            <label>
              Adres (EK-3 listesi için)
              <input value={form.company_address} onChange={(e) => set('company_address', e.target.value)} required />
            </label>
          </fieldset>
          <fieldset>
            <legend>Staj</legend>
            <div className="cols">
              <label>
                Staj türü
                <select value={form.kind} onChange={(e) => set('kind', e.target.value as ApplicationForm['kind'])}>
                  <option value="yaz">Yaz stajı (EK-1)</option>
                  <option value="donem_ici">Dönem içi staj (EK-1A)</option>
                </select>
              </label>
              <label>
                Kaçıncı staj
                <select value={form.internship_no} onChange={(e) => set('internship_no', Number(e.target.value))}>
                  <option value={1}>1. staj</option>
                  <option value={2}>2. staj</option>
                </select>
              </label>
              {text('start_date', 'Başlama tarihi (pazartesi)', { type: 'date', required: true })}
              {text('work_days', 'Gün sayısı (iş günü)', { type: 'number', min: 1, max: 60, step: 0.5, required: true })}
              {yesNo('saturday_included', 'Cumartesi çalışılıyor mu?')}
              {yesNo('paid', 'Ücret alıyor mu?')}
            </div>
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
            <p className="info">
              Bitiş tarihi: <strong>{endDate ? fmtDate(endDate) : '—'}</strong>
              <span className="small muted"> (resmi tatiller ve arife günleri akademik takvime göre hesaba katılır)</span>
            </p>
          </fieldset>
          <fieldset>
            <legend>İşveren veya yetkilinin</legend>
            <div className="cols">
              {text('supervisor_name', 'Adı soyadı', { required: true })}
              {text('supervisor_title', 'Görev unvanı', { required: true })}
              {text('supervisor_email', 'E-posta', { type: 'email' })}
              {text('supervisor_phone', 'Telefon')}
            </div>
          </fieldset>
          <div className="row">
            <button disabled={busy}>{app ? 'Değişiklikleri kaydet' : 'Kaydet'}</button>
            {saved && <span className="ok">{saved}</span>}
          </div>

          <div className="upload-box">
            <strong>İmzalı ve kaşeli formu yükle</strong>
            <p className="small muted">
              İşyeri imzalayıp kaşeledikten ve sen de öğrenci onayını imzaladıktan sonra tarat. Formu kendin doldurduysan
              da buradan yükleyebilirsin. PDF, PNG ya da JPG, en fazla 15 MB.
            </p>
            <input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy || !app}
              onChange={(e) => e.target.files?.[0] && upload('ek1', e.target.files[0])} />
            {!app && <p className="small muted">Yüklemeden önce formdaki bilgileri bir kez kaydet.</p>}
            {ek1Doc && <p className="ok small">Yüklendi: {ek1Doc.original_name}</p>}
          </div>
        </form>
        <OfficialFormPanel appId={app?.id ?? null} form="ek1" blank={form.kind === 'donem_ici' ? 'ek1a' : 'ek1'}
          title={`${formName} Zorunlu Staj Kabul Formu`} version={version}
          defaultEmail={form.supervisor_email || form.company_email || ''} />
        </div>
      )}

      {panel === 'ek2' && app && (
        <div className="form-split">
        <form className="card" onSubmit={(e) => save(e, 'ek2')}>
          <h3>EK-2 Staj Ücretlerine İşsizlik Fonu Katkısı Öğrenci ve İşveren Bilgi Formu</h3>
          <p className="small muted">
            Ücretli stajda firma, ödediği ücretin bir kısmını işsizlik fonundan geri alır. Firma bilgilerini işyerinden
            alıp gir; sen ve firma yetkilisi imzalayın (firma kaşesiyle), taratıp yükle. Kamu kurumlarında
            staj yapanlar için gerekmez. Staj bitince ücret dekontu mfstaj@balikesir.edu.tr'ye gönderilir.
          </p>
          <div className="cols">
            {text('tax_no', 'İşletme/firma vergi no', { required: form.paid })}
            {text('tax_office', 'Vergi dairesi', { required: form.paid })}
            {text('bank_name', 'Firma banka / şube adı', { required: form.paid })}
            {text('iban', 'IBAN', { required: form.paid, placeholder: 'TR..' })}
            {text('wage', 'Stajyere ödenecek ücret (TL)', { inputMode: 'decimal' })}
          </div>
          <div className="row">
            <button disabled={busy}>Kaydet</button>
            {saved && <span className="ok">{saved}</span>}
          </div>
          <div className="upload-box">
            <strong>İmzalı ve kaşeli EK-2'yi yükle</strong>
            <p className="small muted">Öğrenci ve firma bölümleri imzalandıktan sonra tarat. PDF, PNG ya da JPG.</p>
            <input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy}
              onChange={(e) => e.target.files?.[0] && upload('ek2', e.target.files[0])} />
            {ek2Doc && <p className="ok small">Yüklendi: {ek2Doc.original_name}</p>}
          </div>
        </form>
        <OfficialFormPanel appId={app.id} form="ek2" blank="ek2" title="EK-2 İşsizlik Fonu Katkısı Bilgi Formu"
          version={version} defaultEmail={form.supervisor_email || form.company_email || ''} />
        </div>
      )}

      {panel === 'transkript' && app && (
        <div className="card">
          <h3>Transkript</h3>
          <p className="small muted">
            Dönem içi stajda, staj günlerinde devam zorunluluğu olan dersin olmadığını göstermek için OBS'den alınan
            e-imzalı ya da ıslak imzalı transkript gerekir.
          </p>
          <input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy}
            onChange={(e) => e.target.files?.[0] && upload('transkript', e.target.files[0])} />
          {trDoc && <p className="ok small">Yüklendi: {trDoc.original_name}</p>}
        </div>
      )}

      {panel === 'ek3' && app && (
        <form className="card" onSubmit={(e) => save(e, null)}>
          <h3>EK-3 Staj bürosu listesi</h3>
          <p className="small muted">
            Komisyon onaylanan başvuruları staj bürosuna tek bir Excel listesiyle gönderir. Senin satırın aşağıdaki
            bilgilerden oluşur; eksik varsa tamamla.
          </p>
          <dl className="summary">
            <dt>Ad soyad / T.C.</dt><dd>{form.full_name} / {form.tc_no}</dd>
            <dt>Doğum tarihi</dt><dd>{form.birth_date && fmtDate(form.birth_date)}</dd>
            <dt>Telefon / e-posta</dt><dd>{form.phone} / {form.email}</dd>
            <dt>Staj tarihleri</dt><dd>{form.start_date && fmtDate(form.start_date)} – {app.end_date && fmtDate(app.end_date)} ({form.work_days} iş günü)</dd>
            <dt>Ücret</dt><dd>{form.paid ? 'Ücretli' : 'Ücretsiz'}</dd>
            {form.paid && (
              <>
                <dt>Vergi no / dairesi</dt><dd>{form.tax_no || '—'} / {form.tax_office || '—'}</dd>
                <dt>Banka / IBAN</dt><dd>{form.bank_name || '—'} / {form.iban || '—'}</dd>
              </>
            )}
            <dt>İşyeri</dt><dd>{form.company_name}</dd>
          </dl>
          <div className="cols">
            {text('company_address', 'İşyeri adresi', { required: true })}
            {text('company_contact_phone', 'İşyeri telefonu', { required: true })}
            {text('company_staff_count', 'İşyerindeki personel sayısı', { type: 'number', min: 1, required: true })}
          </div>
          <button disabled={busy}>Kaydet</button>
        </form>
      )}

      <h2>3. Gönder</h2>
      <div className="card">
        {missing.length > 0 ? (
          <>
            <p>Göndermeden önce şunlar eksik:</p>
            <ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul>
          </>
        ) : (
          <p className="ok">Her şey tamam. Gönderdiğinde başvurun komisyonun incelemesine düşer.</p>
        )}
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button onClick={submit} disabled={busy || missing.length > 0}>
            {app?.status === 'duzeltme_istendi' ? 'Düzeltilmiş başvuruyu gönder' : 'Başvuruyu gönder'}
          </button>
          {app?.status === 'taslak' && <button className="secondary" onClick={remove}>Taslağı sil</button>}
        </div>
      </div>
    </div>
  )
}
