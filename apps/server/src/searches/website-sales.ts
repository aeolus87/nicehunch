import { socialAccount } from '@briefavane/core'
import type { Lead } from '../leads/lead.model.js'

export type PresenceReview = {
  node: string
  name: string
  address: string
  presence: 'Own website' | 'Social profile found' | 'No standalone site found' | 'Unresolved'
  source: string
  phone?: string
  email?: string
  socialUrl?: string
  note?: string
}
const practiceSite = (
  node: string,
  name: string,
  address: string,
  source: string,
): PresenceReview => ({ node, name, address, source, presence: 'Own website' })

// First publicly researched Sydney batch. Keep the review date fixed when a search is repeated.
const checked = '2026-11-24'
const reviews: PresenceReview[] = [
  practiceSite('5776398153', 'nib Dental Care', 'Chatswood', 'https://nibdental.com.au/'),
  practiceSite(
    '10705444312',
    'Sprout Dental Surgery',
    '381–383 Victoria Avenue, Chatswood',
    'https://drchen.com.au/',
  ),
  practiceSite(
    '12470915627',
    'Crown Dental Surgery',
    '11 Spring Street, Chatswood',
    'https://www.crowndentalsurgery.com.au/contact-us',
  ),
  practiceSite(
    '13475681556',
    'Station Dental',
    '430 Victoria Avenue, Chatswood',
    'https://stationdental.com.au/our-location/',
  ),
  practiceSite(
    '13646779956',
    'Advance Dental Care',
    '30 Anderson Street, Chatswood',
    'https://advancedentalcare.com.au/contact-us/',
  ),
  practiceSite(
    '3996822757',
    'Pacific Smiles Dental',
    'Sydney CBD',
    'https://pacificsmilesdental.com.au/locations/sydney-cbd/',
  ),
  practiceSite(
    '7567570221',
    'Sydney CBD Dentist / Wynyard Dental',
    '131 Clarence Street, Sydney',
    'https://www.cleardental.com.au/sydney-dentist.html',
  ),
  practiceSite(
    '12310928872',
    'Anew Smile',
    '1 Castlereagh Street, Sydney',
    'https://www.anewsmile.com.au/location/sydney',
  ),
  {
    node: '5337688297',
    name: 'Dr Veytsblit Dental Surgery',
    socialUrl: 'https://www.facebook.com/DrVeytsblit/',
    address: 'G01/282 Oxford Street, Bondi Junction',
    presence: 'Social profile found',
    phone: '+61 2 9386 9682',
    email: 'janev1313@hotmail.com',
    source:
      'https://airflowdentalspa.com.au/practice/australia-1/new-south-wales/bondi-junction/dr-veytsblit-dental-surgery/',
    note: 'The provider directory links to Facebook as the practice website. No standalone site surfaced in searches by practice name, address and phone. Dentist.com.au corroborates the public phone and address. The generic Oxford Street map pin is a probable location match.',
  },
]
function reviewedProfiles(item: PresenceReview) {
  const account = socialAccount(item.socialUrl ?? '')
  return account
    ? [{ platform: account.platform, url: account.url, source: item.source, checked }]
    : undefined
}
export function savedSocials(lead: Lead) {
  if (lead.socials?.length) return lead.socials
  const review = reviews.find(
    (item) =>
      item.socialUrl &&
      item.name === lead.name &&
      item.source === lead.source &&
      'live-osm-node-' + item.node === lead.id,
  )
  return review && reviewedProfiles(review)
}
export function websiteSales(
  contacts: 'Phone' | 'Email' | 'Phone and email' | 'Phone or email' = 'Phone or email',
  batch = reviews,
) {
  const rows: Lead[] = []
  for (const item of batch) {
    if (item.presence !== 'Social profile found' && item.presence !== 'No standalone site found')
      continue
    if (contacts === 'Phone and email' && (!item.phone || !item.email)) continue
    if (!(contacts !== 'Email' && item.phone) && !(contacts !== 'Phone' && item.email)) continue
    rows.push({
      id: 'live-osm-node-' + item.node,
      name: item.name,
      market: 'Sydney, AU',
      kind: 'Dental clinic',
      address: item.address,
      phone: item.phone,
      email: item.email,
      socials: reviewedProfiles(item),
      source: item.source,
      checked,
      directory: 'https://www.openstreetmap.org/node/' + item.node,
      signal: [item.presence, item.note].filter(Boolean).join('. '),
    })
  }
  return {
    mode: 'website-sales' as const,
    screened: batch.length,
    criteria: { market: 'Sydney', category: 'Dental clinic', contact: contacts },
    rows,
    warnings: [] as string[],
    reviews: batch.map(({ name, presence, source }) => ({ name, presence, source })),
    checked,
  }
}
