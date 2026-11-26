import assert from 'node:assert/strict'
import { test } from 'node:test'
import { benchmarkPeople, peopleCsv } from './people-export.mjs'

test('a business contact is separate from its officer and a published staff mailbox', () => {
  const company = {
    id: 'business-1',
    name: 'Example Co',
    email: 'info@example.org',
    source: 'https://example.org',
  }
  const staff = {
    ...company,
    id: 'staff-1',
    name: 'Alex Lee',
    email: 'alex@example.org',
    kind: 'Director',
  }
  const [officer, person] = benchmarkPeople([
    company,
    { ...company, officer: { name: 'Sam Lee', role: 'CEO' } },
    staff,
  ])
  assert.equal(officer.name, 'Sam Lee')
  assert.equal(officer.email, undefined)
  assert.equal(person.email, staff.email)
  assert.deepEqual(
    benchmarkPeople([company, { ...company, id: 'yc-123', organizationSource: company.source }]),
    [],
  )
  assert.equal(
    benchmarkPeople([{ ...staff, id: 'web-123', organizationSource: company.source }]).length,
    1,
  )
})

test('a miss is preserved and an incomplete or failed run cannot masquerade as a miss', () => {
  const prompts = [{ query_id: 'a', prompt: 'Find "A", please' }]
  const row = { id: 'a', httpStatus: 200, returnedRows: 0 }
  const exportRow = (c) => peopleCsv({ totalCases: 1, cases: [c] }, prompts)
  assert.match(exportRow(row), /"Find ""A"", please","\[\]"/)
  assert.throws(() => exportRow({ ...row, httpStatus: 503 }))
  assert.throws(() => exportRow({ ...row, returnedRows: 1 }))
})
