import { it, expect } from 'vitest'
import { tenderBrief, searchTenders, currentNotice } from './nyc-tenders.js'
it('keeps competitive, current, published notices with a future New York deadline and both requested contacts', async () => {
  const plan = tenderBrief(
    'Find 5 open NYC tenders for construction with a public email and phone',
  )!
  const row = {
    request_id: '20261118001',
    agency_name: 'Housing Authority',
    short_title: 'Construction of school',
    pin: '123',
    section_name: 'Procurement',
    type_of_notice_description: 'Solicitation',
    selection_method_description: 'Competitive Sealed Bids',
    email: 'bids@housing.example',
    contact_phone: '212-555-0123',
    due_date: '2026-11-26T10:00:00',
    start_date: '2026-11-24T00:00:00',
  }
  const data = [
    row,
    { ...row, request_id: '20261118002' },
    ...[
      { due_date: '2026-11-26T08:59:00' },
      { start_date: '2026-11-27T00:00:00' },
      { contact_phone: '' },
      { type_of_notice_description: 'Intent to Award' },
      { short_title: 'Cancelled: construction of school' },
      { short_title: 'School catering' },
      { agency_name: 'Construction Fund', short_title: 'Construction Fund RFP for Audit Services' },
      { selection_method_description: 'Request for Information' },
      { selection_method_description: 'Competitive Sealed Bids/Pre-Qualified List' },
    ].map((x, i) => ({ ...row, ...x, pin: String(i) })),
    { ...row, pin: 'closed', request_id: '20261118003' },
  ]
  const result = await searchTenders(
    plan,
    AbortSignal.timeout(1000),
    async () => data,
    async (u) => !u.endsWith('003'),
    new Date('2026-11-26T14:00:00Z'),
  )
  expect(result.rows.map((x) => x.id)).toEqual(['nyc-tender-20261118001'])
  const software = await searchTenders(
    tenderBrief('Find NYC tenders for software')!,
    AbortSignal.timeout(1000),
    async () => [{ ...row, short_title: 'Facility Maintenance Information System' }],
    async () => true,
    new Date('2026-11-26T14:00:00Z'),
  )
  expect(software.rows).toHaveLength(1)
  expect(result.sources[0].title).toBe(row.short_title)
  expect(currentNotice('<div>Historic</div><label>Status</label>Current opportunities')).toBe(false)
  expect(currentNotice('<div> Current </div><label for="form_control">Status</label>')).toBe(true)
})
