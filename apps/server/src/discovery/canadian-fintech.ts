import { fetchApproved } from './fetch-approved.js'
import { publicUrl, limited } from './public-page.js'

const origin = 'https://ecosystem.fintechcadence.com'
type Entry = {
  startup_name?: string
  website?: string
  country?: string
  city?: string
  hidden?: boolean
  slug?: string
  no_of_employees?: number
}
export async function canadianFintech(
  city: string,
  signal: AbortSignal,
  fetchDirectory = fetchApproved,
) {
  const url = new URL(origin)
  const limit = 1_500_000
  const firstDeadline = AbortSignal.any([signal, AbortSignal.timeout(4500)])
  let response = await fetchDirectory(url, limit, firstDeadline, undefined, true).catch(
    (error: unknown) => {
      if (signal.aborted) throw error
      return undefined
    },
  )
  if (!response || [408, 500, 502, 503, 504].includes(response.status)) {
    await response?.body?.cancel()
    signal.throwIfAborted()
    response = await fetchDirectory(url, limit, signal, undefined, true)
  }
  if (!response.ok) throw Error('Canadian fintech directory unavailable')
  const html = await limited(response, limit)
  const embedded = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(
    html,
  )?.[1]
  if (!embedded) throw Error('Missing public company listings')
  const categories = JSON.parse(embedded).props.pageProps.categories as { entities: Entry[] }[]
  const entries = categories
    .flatMap((c) => c.entities)
    .filter(
      (e) => !e.hidden && e.country === 'Canada' && e.city?.toLowerCase() === city.toLowerCase(),
    )
  entries.sort((a, b) => (Number(b.no_of_employees) || 0) - (Number(a.no_of_employees) || 0))
  return entries.flatMap((e) => {
    if (!e.website || !e.startup_name || !/^[a-f0-9]{32}$/.test(e.slug || '')) return []
    try {
      const website = publicUrl(
        /^https?:\/\//i.test(e.website) ? e.website : 'https://' + e.website,
      )
      return [
        {
          name: e.startup_name,
          businessWebsite: website.origin,
          market: city + ', Canada',
          kind: 'Fintech',
          source: origin + '/company/' + e.slug,
        },
      ]
    } catch {
      return []
    }
  })
}
