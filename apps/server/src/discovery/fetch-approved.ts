// Optional transport for fixed directory endpoints and administrator-approved
// origins on hosts where outbound HTTPS requires a managed proxy.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const run = promisify(execFile)
export async function fetchApproved(
  url: URL,
  limit: number,
  signal: AbortSignal,
  form?: URLSearchParams,
  compressed = false,
) {
  const headers = { 'User-Agent': 'NiceHunchResearch/0.1' }
  if (process.env.BRIEFAVANE_PROXY_TRANSPORT !== 'curl')
    return fetch(url, {
      signal,
      headers,
      redirect: 'manual',
      method: form ? 'POST' : 'GET',
      body: form,
    })
  // Redirects are deliberately returned to the caller for origin validation.
  const { stdout } = await run(
    'curl',
    [
      '--disable',
      '--silent',
      ...(compressed ? ['--compressed'] : []),
      '--show-error',
      '--proto',
      '=https',
      '--max-time',
      '16',
      '--max-filesize',
      String(limit),
      '--user-agent',
      headers['User-Agent'],
      ...(form ? ['--data', form.toString()] : []),
      '--write-out',
      '\n%{json}',
      '--',
      url.href,
    ],
    { signal, encoding: 'buffer', maxBuffer: limit + 32000 },
  )
  const split = stdout.lastIndexOf(10)
  const meta = JSON.parse(stdout.subarray(split + 1).toString())
  return new Response(stdout.subarray(0, split), {
    status: meta.response_code,
    headers: { 'content-type': meta.content_type ?? '', location: meta.redirect_url ?? '' },
  })
}
