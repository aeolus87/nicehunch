import { parse } from 'smol-toml'
import { fetchApproved } from './fetch-approved.js'
import { limited } from './public-page.js'

export function publicDeveloperEmail(value: unknown) {
  return typeof value === 'string' &&
    /^[\w.!%+-]+@[\w.-]+\.[a-z]{2,}$/i.test(value) &&
    !/(?:noreply|no-reply)/i.test(value)
    ? value
    : undefined
}

type Owner = { login: string; name?: string }
function namedEmail(authors: unknown[], owner: Owner) {
  const names = [owner.login, owner.name].filter(Boolean).map((n) => n!.trim().toLowerCase())
  const emails = new Set<string>()
  for (const author of authors) {
    let name, email
    if (typeof author === 'string') {
      const entry = /^\s*([^<>,]+?)\s*<([^<>]+)>\s*$/.exec(author)
      if (entry) [, name, email] = entry
    } else if (author && typeof author === 'object' && 'name' in author && 'email' in author) {
      name = author.name
      email = author.email
    }
    if (
      typeof name === 'string' &&
      names.includes(name.trim().toLowerCase()) &&
      publicDeveloperEmail(email)
    )
      emails.add(String(email).toLowerCase())
  }
  if (emails.size === 1) return [...emails][0]
}

async function publicFile(url: URL, signal: AbortSignal) {
  const limit = url.hostname === 'pypi.org' ? 2000000 : 160000
  const response = await fetchApproved(url, limit, signal, undefined, true)
  if (response.ok) return limited(response, limit)
}

export async function declaredAuthorContact(
  owner: Owner,
  repo: string,
  language: string,
  signal: AbortSignal,
  read = publicFile,
) {
  const project = 'https://github.com/' + owner.login + '/' + repo
  const file =
    language === 'rust' ? 'Cargo.toml' : language === 'python' ? 'pyproject.toml' : undefined
  if (!file) return
  const raw = new URL(
    'https://raw.githubusercontent.com/' + owner.login + '/' + repo + '/HEAD/' + file,
  )
  const contents = await read(raw, signal).catch(() => undefined)
  if (contents) {
    try {
      const manifest = parse(contents) as {
        package?: { authors?: unknown[] }
        workspace?: { package?: { authors?: unknown[] } }
        project?: { authors?: unknown[]; maintainers?: unknown[] }
        tool?: { poetry?: { authors?: unknown[] } }
      }
      const sections =
        language === 'rust'
          ? [manifest.package?.authors, manifest.workspace?.package?.authors]
          : [
              manifest.project?.authors,
              manifest.project?.maintainers,
              manifest.tool?.poetry?.authors,
            ]
      const email = namedEmail(
        sections.flatMap((s) => (Array.isArray(s) ? s : [])),
        owner,
      )
      if (email) return { email, source: raw.href }
    } catch {
      /* Older projects may use a different packaging format. */
    }
  }
  if (language !== 'python' || !/^[a-z0-9][a-z0-9._-]*$/i.test(repo)) return
  const url = new URL('https://pypi.org/pypi/' + repo + '/json')
  const metadata = await read(url, signal)
  if (!metadata) return
  const { info } = JSON.parse(metadata)
  if (
    !info ||
    !Object.values(info.project_urls || {}).some(
      (link) =>
        typeof link === 'string' &&
        link.replace(/(?:\.git)?\/?$/, '').toLowerCase() === project.toLowerCase(),
    )
  )
    return
  const authors = [
    ['author', 'author_email'],
    ['maintainer', 'maintainer_email'],
  ].flatMap(([name, email]) =>
    typeof info[email] === 'string' ? [info[email], { name: info[name], email: info[email] }] : [],
  )
  const email = namedEmail(authors, owner)
  if (email) return { email, source: url.href }
}
