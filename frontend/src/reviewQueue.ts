import type { Application, Status } from './api'

/** Hocanın bakması gereken durumlar. */
const AWAITING: Status[] = ['hoca_incelemesinde', 'defter_incelemede']

const pending = (a: Application) => a.requests.find((r) => r.status === 'bekliyor')

export const isAwaiting = (a: Application) => AWAITING.includes(a.status) || !!pending(a)

/** Başvurunun hocanın önüne son düştüğü an; düzeltilip geri gelen başvuruda yeniden gönderim zamanı. */
export function waitingSince(a: Application): number {
  const request = pending(a)
  if (request) return new Date(request.created_at).getTime()
  const arrival = a.events.filter((e) => e.to_status === a.status).at(-1)?.created_at
  return new Date(arrival ?? a.submitted_at ?? a.created_at).getTime()
}

/** Ön kontroldeki uyarı sayısı. Defter incelemesinde başvurunun ön kontrolü artık önemli değildir. */
export const warningCount = (a: Application) =>
  a.status === 'hoca_incelemesinde' ? (a.checks ?? []).filter((c) => c.result === 'uyari').length : 0

/** İnceleme bekleyenler, en uzun bekleyen en üstte. */
export const reviewQueue = (apps: Application[]) =>
  apps.filter(isAwaiting).sort((a, b) => waitingSince(a) - waitingSince(b) || a.id - b.id)

/** İncelenen başvurudan sonra gelen; sıranın sonundaysa en baştaki. */
export const nextInQueue = (queue: Application[], since: number): Application | undefined =>
  queue.find((a) => waitingSince(a) >= since) ?? queue[0]
