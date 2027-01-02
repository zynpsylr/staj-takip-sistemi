export type Role = 'student' | 'commission'

export type Status =
  | 'taslak'
  | 'hoca_incelemesinde'
  | 'duzeltme_istendi'
  | 'onaylandi'
  | 'buroya_gonderildi'
  | 'imzali_belge_yuklendi'
  | 'defter_bekleniyor'
  | 'defter_incelemede'
  | 'defter_duzeltme_istendi'
  | 'staj_onaylandi'
  | 'aktarildi'
  | 'iptal_edildi'

export const STATUS_LABELS: Record<Status, string> = {
  taslak: 'Taslak (imza bekleniyor)',
  hoca_incelemesinde: 'Hoca incelemesinde',
  duzeltme_istendi: 'Düzeltme istendi',
  onaylandi: 'Onaylandı',
  buroya_gonderildi: 'Staj bürosuna gönderildi',
  imzali_belge_yuklendi: 'İmzalı belge yüklendi',
  defter_bekleniyor: 'Defter bekleniyor',
  defter_incelemede: 'Defter incelemede',
  defter_duzeltme_istendi: 'Defter düzeltme istendi',
  staj_onaylandi: 'Staj onaylandı',
  aktarildi: 'Danışmanlara aktarıldı',
  iptal_edildi: 'İptal edildi',
}

export interface User {
  id: number
  email: string
  full_name: string
  role: Role
  student_no: string | null
}

export interface Check {
  no: number
  title: string
  result: 'ok' | 'uyari' | 'bilinmiyor'
  message: string
  source: 'kod' | 'yz'
}

export interface Doc {
  id: number
  kind: 'ek1' | 'ek2' | 'imzali_kabul' | 'defter' | 'sicil' | 'transkript' | 'rapor'
  original_name: string
  uploaded_at: string
  active: boolean
}

export interface ApplicationForm {
  full_name: string
  tc_no: string
  department: string
  student_no: string
  phone: string
  birth_date: string
  email: string
  internship_no: number
  kind: 'yaz' | 'donem_ici'
  start_date: string
  work_days: number
  saturday_included: boolean
  weekdays: number[] | null
  paid: boolean
  company_name: string
  company_address: string
  company_staff_count: number | null
  company_contact_phone: string
  company_field: string
  company_fax: string | null
  company_sgk_no: string | null
  company_email: string | null
  engineer_info: string | null
  previous_internships: string | null
  abroad: boolean | null
  supervisor_name: string
  supervisor_title: string
  supervisor_email: string | null
  supervisor_phone: string | null
  tax_no: string | null
  tax_office: string | null
  bank_name: string | null
  iban: string | null
  wage: string | null
}

export type RequestKind = 'degisiklik' | 'iptal' | 'rapor'

/** Onaylanan staj için öğrencinin açtığı talep. */
export interface StudentRequest {
  id: number
  kind: RequestKind
  status: 'bekliyor' | 'kabul' | 'ret' | 'geri_cekildi'
  reason: string
  start: string | null
  end: string | null
  response: string | null
  created_at: string
  resolved_at: string | null
  /** Yalnızca komisyona, bekleyen sağlık raporunda. */
  missed_days: number | null
  suggested_end: string | null
}

export interface Application extends ApplicationForm {
  id: number
  status: Status
  status_label: string
  end_date: string
  created_at: string
  submitted_at: string | null
  sicil_received_at: string | null
  commission_note: string | null
  /** Yalnızca komisyona gelir; Staj Bürosu listesiyle aynı kural. */
  bureau_state: 'bekliyor' | 'gonderildi' | null
  checks: Check[] | null
  documents: Doc[]
  requests: StudentRequest[]
  /** Defter ve sicil fişinin son günü; izleyen yarıyıl takvimde yoksa boş. */
  handover_deadline: string | null
  events: { from_status: Status | null; to_status: Status; note: string | null; created_at: string }[]
}

export interface CompletedInternship {
  id: number
  full_name: string
  student_no: string
  internship_no: number
  company_name: string
  start_date: string
  end_date: string
  work_days: number
  status: 'staj_onaylandi' | 'aktarildi'
  sicil_received_at: string
}

export interface Notification {
  id: number
  message: string
  application_id: number | null
  read: boolean
  created_at: string
  link: string | null
}

export interface CalendarEntry {
  id: number
  kind: 'tatil' | 'arife' | 'sinav' | 'ders'
  start: string
  end: string
  label: string
}

export interface Dispatch {
  id: number
  created_at: string
  recipient: string
  application_ids: number[]
}

/** Göndermeden önce gösterilen e-posta. */
export interface DispatchPreview {
  recipient: string
  mode: 'smtp' | 'outbox'
  subject: string
  body: string
  /** body içindeki öğrenci satırları. */
  student_list: string
}

export interface DispatchMail {
  recipient: string
  created_at: string
  subject: string | null
  body: string | null
  attachment: string
  students: string[]
}

const TOKEN_KEY = 'staj-token'
export interface ChatSource {
  n: number
  title: string
  file: string
  page: number | null
  excerpt: string
  cited: boolean
}

export type QuestionStatus = 'cevaplandi' | 'hocaya_iletildi' | 'hoca_cevapladi' | 'dogrulandi' | 'duzeltildi' | 'konu_disi'

export const QUESTION_LABELS: Record<QuestionStatus, string> = {
  cevaplandi: 'Asistan cevapladı',
  hocaya_iletildi: 'Komisyona iletildi',
  hoca_cevapladi: 'Komisyon cevapladı',
  dogrulandi: 'Komisyon doğruladı',
  duzeltildi: 'Komisyon düzeltti',
  konu_disi: 'Konu dışı',
}

export interface ChatQuestion {
  id: number
  question: string
  answer: string
  sources: ChatSource[] | null
  ai: boolean
  status: QuestionStatus
  student_note: string | null
  teacher_answer: string | null
  answered_at: string | null
  faq_id: number | null
  created_at: string
  student_name?: string
}

export interface FaqEntry {
  id: number
  question: string
  answer: string
  origin: string
  created_at: string
}

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (t: string | null) =>
  t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY)

export class ApiError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.status = status
  }
}

function describe(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail))
    return detail.map((d: { loc?: string[]; msg?: string }) => `${d.loc?.slice(-1)[0] ?? ''}: ${d.msg}`).join('\n')
  return 'Beklenmeyen bir hata oluştu'
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init.body && typeof init.body === 'string') headers.set('Content-Type', 'application/json')
  const res = await fetch(path, { ...init, headers })
  if (res.status === 401) setToken(null)
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new ApiError(describe(body.detail), res.status)
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

export async function download(path: string, filename: string) {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${getToken()}` } })
  if (!res.ok) throw new ApiError('Dosya indirilemedi')
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export const idQuery = (ids: number[]) => ids.map((id) => `ids=${id}`).join('&')
export const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('tr-TR') : '—')
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })

