import { fetchApproved } from './fetch-approved.js'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { get } from 'node:https'
import ipaddr from 'ipaddr.js'

export const agent = 'NiceHunchResearch/0.1'
export const maxBytes = 1_500_000
export function publicUrl(raw: string, base?: URL) {
  const url = new URL(raw, base)
  if (url.protocol === 'http:') url.protocol = 'https:'
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname) ||
    isIP(url.hostname) ||
    /(?:^|\.)(localhost|local|internal|test|invalid)$/.test(url.hostname)
  )
    throw Error('Unsupported host')
  url.hash = ''
  return url
}
export async function limited(
  response: Response,
  limit: number,
  encoding: BufferEncoding = 'utf8',
) {
  if (!response.body) throw Error('Empty response')
  const parts: Uint8Array[] = []
  let bytes = 0
  for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
    bytes += part.length
    if (bytes > limit) throw Error('Response too large')
    parts.push(part)
  }
  return Buffer.concat(parts).toString(encoding)
}
type Page = { status: number; type: string; body: string; location?: string }
export type ReadPage = (url: URL, signal: AbortSignal) => Promise<Page>
export const readPage: ReadPage = async (input, signal) => {
  const url = publicUrl(input.href)
  // Administrators may route individually approved HTTPS origins through their egress proxy.
  // Never enable proxy resolution for arbitrary directory-supplied hosts.
  if ((process.env.BRIEFAVANE_TRUSTED_WEB_ORIGINS ?? '').split(',').includes(url.origin)) {
    const res = await fetchApproved(url, maxBytes, signal)
    return {
      status: res.status,
      type: res.headers.get('content-type') ?? '',
      location: res.headers.get('location') ?? undefined,
      body: res.ok
        ? await limited(
            res,
            maxBytes,
            res.headers.get('content-type')?.toLowerCase().includes('application/pdf')
              ? 'latin1'
              : 'utf8',
          )
        : '',
    }
  }
  const answers = await lookup(url.hostname, { all: true, family: 4 })
  if (!answers.length || answers.some((a) => ipaddr.parse(a.address).range() !== 'unicast'))
    throw Error('Non-public address')
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const req = get(
      {
        hostname: answers[0].address,
        servername: url.hostname,
        path: url.pathname + url.search,
        agent: false,
        signal,
        headers: { Host: url.host, 'User-Agent': agent, 'Accept-Encoding': 'identity' },
      },
      (res) => {
        const parts: Buffer[] = []
        let bytes = 0
        res.on('data', (b: Buffer) => {
          bytes += b.length
          if (bytes > maxBytes) req.destroy(Error('Response too large'))
          else parts.push(b)
        })
        res.on('error', reject)
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            type: res.headers['content-type'] ?? '',
            location: res.headers.location,
            body: Buffer.concat(parts).toString(
              res.headers['content-type']?.toLowerCase().includes('application/pdf')
                ? 'latin1'
                : 'utf8',
            ),
          }),
        )
      },
    )
    req.on('error', reject)
  })
}
