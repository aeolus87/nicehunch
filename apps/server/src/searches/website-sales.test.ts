import { expect, it } from 'vitest'
import { websiteSales, type PresenceReview } from './website-sales.js'

it('requires a reviewed presence and the requested contact channel', () => {
  const base: PresenceReview = {
    node: '1',
    name: 'Example clinic',
    address: 'Sydney',
    presence: 'Social profile found',
    source: 'https://example.org',
    phone: '02 1234 5678',
  }
  const batch: PresenceReview[] = [
    base,
    { ...base, node: '2', presence: 'Own website' },
    { ...base, node: '3', presence: 'Unresolved' },
    { ...base, node: '4', phone: undefined },
    {
      ...base,
      node: '5',
      phone: undefined,
      email: 'clinic@example.org',
      presence: 'No standalone site found',
    },
  ]
  expect(websiteSales('Phone', batch).rows.map((row) => row.id)).toEqual(['live-osm-node-1'])
  expect(websiteSales('Email', batch).rows.map((row) => row.id)).toEqual(['live-osm-node-5'])
  expect(websiteSales('Phone or email', batch).rows).toHaveLength(2)
})
