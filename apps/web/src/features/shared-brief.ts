import { watchContacts, watchMarkets, watchTargets, type DirectoryBrief } from '@briefavane/core'
export function briefUrl(w: DirectoryBrief) {
  const url = new URL('/', location.origin)
  url.search = new URLSearchParams({
    brief: '1',
    trade: w.target,
    city: w.market,
    contact: w.contact,
    weekly: w.weekly ? '1' : '0',
    website: w.noSite ? 'none' : 'any',
    action: w.templateId ? 'draft' : 'save',
  }).toString()
  return url.href
}
export function readBrief(query: string) {
  const p = new URLSearchParams(query)
  if (p.get('brief') !== '1') return
  const target = watchTargets.find((v) => v === p.get('trade')),
    market = watchMarkets.find((v) => v === p.get('city')),
    contact = watchContacts.find((v) => v === p.get('contact'))
  if (!target || !market || !contact) return
  const schedule = p.get('weekly') === '1' ? 'every Monday' : 'on demand'
  return (
    'Monitor ' +
    target +
    ' in ' +
    market +
    (p.get('website') === 'none' ? ' with no standalone website' : '') +
    (contact === 'Any' ? '' : ' with public ' + contact.toLowerCase()) +
    ' ' +
    schedule +
    '. ' +
    (p.get('action') === 'draft' ? 'Queue drafts for review.' : 'Save fresh matches.')
  )
}
