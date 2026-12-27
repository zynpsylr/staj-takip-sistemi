import type { DispatchPreview } from './api'

export type Draft = DispatchPreview & {
  ids: number[]
  /** Kayıtlı büro adresi. */
  defaultRecipient: string
  /** Hoca öğrenci satırlarını elle değiştirdiği için liste yeni seçime göre yenilenemedi. */
  listStale: boolean
}

/** Seçim değişince e-postayı yeniler; hocanın yazdıkları korunur, yalnızca öğrenci satırları ve sayısı değişir. */
export function mergeDraft(old: Draft | null, preview: DispatchPreview, ids: number[]): Draft {
  const next = { ...preview, ids, defaultRecipient: preview.recipient, listStale: false }
  if (!old) return next
  const hasList = old.body.includes(old.student_list)
  return {
    ...next,
    recipient: old.recipient === old.defaultRecipient ? preview.recipient : old.recipient,
    subject: old.subject.replace(`${old.ids.length} öğrenci`, () => `${ids.length} öğrenci`),
    body: hasList ? old.body.replace(old.student_list, () => preview.student_list) : old.body,
    listStale: !hasList && (old.listStale || old.student_list !== preview.student_list),
  }
}
