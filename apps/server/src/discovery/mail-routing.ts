import { Resolver } from 'node:dns/promises'

export type MailRouting = 'mx' | 'implicit' | 'unavailable' | 'unknown'

// DNS concerns the domain only. No SMTP connection or mailbox probe is made.
export async function mailRouting(
  domain: string,
  signal: AbortSignal,
  resolver: Pick<Resolver, 'resolveMx' | 'resolve4' | 'resolve6' | 'cancel'> = new Resolver({
    timeout: 1000,
    tries: 1,
  }),
): Promise<MailRouting> {
  if (signal.aborted) return 'unknown'
  const cancel = () => resolver.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    let records: { priority: number; exchange: string }[] = []
    try {
      records = await resolver.resolveMx(domain)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOTFOUND') return 'unavailable'
      if (code !== 'ENODATA') return 'unknown'
    }
    if (records?.some((r) => r.exchange && r.exchange !== '.')) return 'mx'
    if (
      records?.length === 1 &&
      records[0].priority === 0 &&
      ['', '.'].includes(records[0].exchange)
    )
      return 'unavailable'
    if (records?.length || signal.aborted) return 'unknown'
    const answers = await Promise.allSettled([resolver.resolve4(domain), resolver.resolve6(domain)])
    if (answers.some((r) => r.status === 'fulfilled' && r.value.length)) return 'implicit'
    return answers.every(
      (r) => r.status === 'fulfilled' || ['ENODATA', 'ENOTFOUND'].includes(r.reason?.code),
    )
      ? 'unavailable'
      : 'unknown'
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}
