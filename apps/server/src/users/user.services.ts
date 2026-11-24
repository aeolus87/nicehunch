import { createHmac, randomUUID, randomBytes, timingSafeEqual } from 'node:crypto'
const key = process.env.BRIEFAVANE_SESSION_KEY ?? randomBytes(32)
const sign = (id: string) => createHmac('sha256', key).update(id).digest('hex')
export function session(cookie = '') {
  const value = cookie.match(/(?:^|;\s*)briefavane=([\da-f-]+)\.([\da-f]{64})(?:;|$)/)
  if (value && timingSafeEqual(Buffer.from(value[2]), Buffer.from(sign(value[1])))) {
    return { id: value[1], fresh: false, cookie: value[0] }
  }
  const id = randomUUID()
  return { id, fresh: true, cookie: id + '.' + sign(id) }
}
