import { expect, it } from 'vitest'
import { leadsCsv, personProfileUrl, type Lead } from './api'

it('exports published social accounts under their platforms and leaves absent channels empty', () => {
  const row: Lead = {
    id: '1',
    name: 'Bakery',
    address: '',
    market: 'Bristol',
    kind: 'Bakery',
    checked: '',
    signal: '',
    source: 'https://bakery.example',
    phoneSource: 'https://bakery.example/contact',
    officer: { name: 'Jane Doe', role: 'CEO', source: 'https://bakery.example/team' },
    socials: [
      {
        platform: 'Instagram',
        url: 'https://www.instagram.com/bakery/',
        source: 'https://bakery.example',
        checked: '',
      },
    ],
  }
  const [header, withAccount, withoutAccount] = leadsCsv([
    row,
    { ...row, socials: undefined, phoneSource: undefined, officer: undefined },
  ]).split('\r\n')
  const person = { ...row, id: 'profile-robin', source: 'https://uk.linkedin.com/in/robin?trk=abc' }
  const profile = 'https://www.linkedin.com/in/robin/'
  expect(personProfileUrl(person)).toBe(profile)
  expect(leadsCsv([person])).toContain('"' + profile + '"')
  expect(
    personProfileUrl({ ...person, source: 'https://www.linkedin.com/company/robin' }),
  ).toBeUndefined()
  expect(
    personProfileUrl({ ...person, source: 'https://linkedin.com.example.net/in/robin' }),
  ).toBeUndefined()
  expect(
    header.endsWith(
      '"Facebook","Instagram","LinkedIn company","Bluesky","Professional profile source","Phone source","Representative source","Work email verification provider","Work email verified at","Work email provenance"',
    ),
  ).toBe(true)
  expect(
    withAccount.endsWith(
      '"","https://www.instagram.com/bakery/","","","","https://bakery.example/contact","https://bakery.example/team","","",""',
    ),
  ).toBe(true)
  const verified = {
    ...person,
    employerDomain: 'bakery.example',
    email: 'robin@bakery.example',
    workEmail: {
      provider: 'Hunter' as const,
      checked: '2026-11-26T10:00:00Z',
      provenance: 'inferred',
    },
  }
  const [, verifiedRow] = leadsCsv([verified]).split('\r\n')
  expect(verifiedRow).toContain('"bakery.example","' + profile + '"')
  expect(verifiedRow.endsWith('"Hunter","2026-11-26T10:00:00Z","inferred"')).toBe(true)
  expect(withoutAccount.endsWith('"","",""')).toBe(true)
})
