import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('searches the catalog from the production app', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('NiceHunch')
  await page.getByLabel('Search criteria').fill('Cafés in Manchester')
  await page.getByRole('button', { name: 'Search leads' }).click()
  await expect(page.getByRole('heading', { name: 'Search results' })).toBeVisible()
  await expect(page.getByText(/Saved catalog.*screened/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'View source' }).first()).toBeVisible()
})

test('shared rules become a private watchlist recoverable from another browser', async ({
  page,
  browser,
}) => {
  const name = 'designer-' + Date.now(),
    password = 'fixture password for testing'
  await page.goto(
    '/?brief=1&trade=Plumbers&city=Melbourne&contact=Email+and+phone&weekly=1&website=none&action=save',
  )
  await page.getByRole('button', { name: 'Use this brief' }).click()
  await expect(page.getByRole('dialog')).toContainText('No standalone site found')
  await page.getByRole('button', { name: 'Save watchlist' }).click()
  await page.waitForURL('**/#watchlists')
  await expect(page.getByText('Plumbers in Melbourne', { exact: true })).toBeVisible()
  await page.goto('/#account')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await page.getByLabel('Username').fill(name)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByLabel('Recovery key')).toBeVisible()
  await page.getByRole('button', { name: 'I saved my key' }).click()
  const second = await browser.newContext()
  try {
    const other = await second.newPage()
    await other.goto(new URL('/#account', page.url()).href)
    await other.getByLabel('Username').fill(name)
    await other.getByLabel('Password', { exact: true }).fill(password)
    await other.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(other.getByRole('heading', { name: 'Find your next leads' })).toBeVisible()
    await other.goto(new URL('/#watchlists', page.url()).href)
    await expect(other.getByText('Plumbers in Melbourne', { exact: true })).toBeVisible()
  } finally {
    await second.close()
  }
})

test('expands a recent design search only after the user asks for older open postings', async ({
  page,
}) => {
  const brief = 'Find 5 recent remote freelance design projects'
  const expanded = 'Find 5 open remote freelance design projects'
  const prompts: string[] = []
  await page.route('**/api/search', async (route) => {
    const query = route.request().postDataJSON().prompt
    prompts.push(query)
    await route.fulfill({
      json: {
        mode: 'web',
        criteria: { market: '', category: 'Design', contact: 'Project posting' },
        rows: [],
        sources: [],
        warnings: [],
        screened: 12,
        requested: 5,
        ...(query === brief ? { expandedBrief: expanded } : {}),
      },
    })
  })
  await page.goto('/')
  await page.getByLabel('Search criteria').fill(brief)
  await page.getByRole('button', { name: 'Search leads' }).click()
  const more = page.getByRole('button', { name: 'Include older open postings' })
  await expect(more).toBeVisible()
  expect(prompts).toEqual([brief])
  await more.click()
  await expect(more).toHaveCount(0)
  expect(prompts).toEqual([brief, expanded])
})

test('business-email starter submits the editable website and phone requirements', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Business emails.*Bristol bakeries/ }).click()
  const input = page.getByLabel('Search criteria')
  await expect(input).toHaveValue(
    'Find 3 bakeries in Bristol, England with a website-confirmed email and phone',
  )
  const brief = 'Find 3 cafes in Lyon, France with an email on their website'
  await input.fill(brief)
  await page.route('**/api/search', (route) =>
    route.fulfill({
      json: {
        mode: 'web',
        rows: [],
        sources: [],
        screened: 9,
        requested: 3,
        websiteChecks: { attempted: 4, readError: 1, noMatchingEmail: 3, unavailableMailDomain: 0 },
        criteria: { market: 'Lyon, France', category: 'Café', contact: 'email' },
        warnings: [],
      },
    }),
  )
  const sent = page.waitForRequest((req) => new URL(req.url()).pathname === '/api/search')
  await page.getByRole('button', { name: 'Search leads' }).click()
  expect((await sent).postDataJSON()).toMatchObject({ prompt: brief, mode: 'web' })
  await expect(page.getByRole('heading', { name: 'Search results' })).toBeVisible()
  await page.getByText('Website checks (4)').click()
  await expect(page.getByText(/1 unavailable · 3 without a matching public email/)).toBeVisible()
})

test('social-only search opens the profile and its publisher evidence from results', async ({
  page,
}) => {
  const url = 'https://www.instagram.com/testcafe/'
  const source = 'https://testcafe.example/'
  const lead = {
    id: 'social-1',
    name: 'Test Café',
    kind: 'Café',
    market: 'Lyon',
    address: '',
    source,
    checked: '2026-11-26',
    signal: 'The business website links to Instagram.',
    socials: [{ platform: 'Instagram', url, source, checked: '2026-11-26' }],
  }
  await page.route('**/api/search', (route) =>
    route.fulfill({
      json: {
        mode: 'web',
        rows: [lead],
        sources: [{ title: lead.name, url: source, description: lead.signal }],
        warnings: [],
        screened: 8,
        requested: 3,
        profileChecks: { attempted: 4, unavailable: 2, matched: 1 },
        criteria: { market: 'Lyon', category: 'Café', contact: 'Any' },
      },
    }),
  )
  await page.goto('/')
  await page.getByLabel('Search criteria').fill('Find 3 cafes in Lyon with Instagram profiles')
  await page.getByRole('button', { name: 'Search leads' }).click()
  await expect(page.getByRole('link', { name: 'Test Café on Instagram' })).toHaveAttribute(
    'href',
    url,
  )
  await page.getByText('Social profile checks (4)').click()
  await expect(page.getByText('1 business matched · 2 websites unavailable')).toBeVisible()
  await page.getByRole('button', { name: 'View source' }).click()
  await expect(
    page.getByRole('dialog').getByRole('link', { name: 'Profile source' }),
  ).toHaveAttribute('href', source)
})

test('opens direct social discovery from the research starter', async ({ page }) => {
  const source = 'https://bsky.app/profile/books.example'
  const checked = '2026-11-26'
  await page.route('**/api/search', (route) =>
    route.fulfill({
      json: {
        mode: 'web',
        rows: [
          {
            id: 'bsky-demo',
            name: 'Books',
            kind: 'Bookshop',
            source,
            checked,
            market: '',
            address: '',
            signal: 'Independent bookshop',
            socials: [{ platform: 'Bluesky', url: source, source, checked }],
          },
        ],
        screened: 5,
        requested: 5,
        sources: [{ url: source, title: 'Books', description: 'Business profile' }],
        criteria: { market: '', category: 'Bookshop', contact: 'Bluesky' },
        warnings: [],
      },
    }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: /Social discovery.*Bluesky/ }).click()
  await expect(page.getByLabel('Search criteria')).toHaveValue('Find 5 bookshops on Bluesky')
  await page.getByRole('button', { name: 'Search leads' }).click()
  await expect(page.getByRole('link', { name: 'Books on Bluesky' })).toHaveAttribute('href', source)
})

test('a named lead with a public profile has a usable channel in results and details', async ({
  page,
}) => {
  const profile = 'https://www.linkedin.com/in/test-manager/'
  const source = 'https://example.org/team'
  await page.route('**/api/search', (route) =>
    route.fulfill({
      json: {
        mode: 'web',
        rows: [
          {
            id: 'staff-example',
            name: 'Robin Hill',
            kind: 'Head of Marketing',
            source,
            checked: '2026-11-26',
            market: '',
            address: '',
            signal: 'Published staff directory',
            professionalProfile: {
              employerDomain: 'example.org',
              url: profile,
              source: 'https://directory.example/team',
            },
          },
        ],
        screened: 1,
        sources: [],
        warnings: [],
        criteria: { market: '', category: 'Staff directory', contact: 'Any' },
      },
    }),
  )
  await page.goto('/')
  await page.getByLabel('Search criteria').fill('Find the Head of Marketing at example.org')
  await page.getByRole('button', { name: 'Search leads' }).click()
  const row = page.getByRole('row').filter({ hasText: 'Robin Hill' })
  await expect(row).toContainText('Head of Marketing')
  await expect(row).not.toContainText('No listed contact')
  await expect(row.getByRole('link', { name: 'Robin Hill on LinkedIn' })).toHaveAttribute(
    'href',
    profile,
  )
  await row.getByRole('button', { name: 'Robin Hill' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('link', { name: 'Robin Hill on LinkedIn' })).toHaveText(
    /Robin Hill on LinkedIn/,
  )
  await expect(dialog.getByRole('link', { name: 'Profile source' })).toHaveAttribute(
    'href',
    'https://directory.example/team',
  )
  await expect(dialog.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', source)
  await expect(dialog).toContainText('No listed email or phone')
})

test('filters saved people by role and personal LinkedIn on a phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const base = {
    kind: 'Head of Marketing',
    checked: '2026-11-26',
    market: '',
    address: '',
    signal: 'Published profile',
  }
  await page.route('**/api/leads', (route) =>
    route.fulfill({
      json: [
        {
          ...base,
          id: 'profile-person',
          name: 'Robin Hill',
          source: 'https://www.linkedin.com/in/robin-hill/',
        },
        {
          ...base,
          id: 'company',
          name: 'Hill Co',
          source: 'https://www.linkedin.com/company/hill/',
        },
      ],
    }),
  )
  await page.goto('/#leads')
  await page.getByRole('combobox', { name: 'Contact filter' }).click()
  await page.getByRole('option', { name: 'Personal LinkedIn' }).click()
  await page.getByLabel('Search leads').fill('marketing')
  await expect(page.getByRole('button', { name: 'Robin Hill' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hill Co' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Robin Hill on LinkedIn' })).toBeVisible()
})

test('shows dated Reddit discussion links as the search result', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/search', (route) =>
    route.fulfill({
      json: {
        mode: 'web',
        criteria: { market: '', category: 'Reddit posts', contact: 'Any' },
        rows: [],
        screened: 1,
        sources: [
          {
            title: 'First standing desk',
            url: 'https://www.reddit.com/r/StandingDesk/comments/1y5gwuz/',
            description: 'r/StandingDesk · 2026-11-25 · Indexed by Arctic Shift',
          },
        ],
        warnings: [],
      },
    }),
  )
  await page.goto('/')
  await page.getByLabel('Search criteria').fill('search reddit for posts about standing desks')
  await page.getByRole('button', { name: 'Search leads' }).click()
  await expect(page.getByRole('status').filter({ hasText: '1 Reddit discussion' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'First standing desk' })).toHaveAttribute(
    'href',
    /comments\/1y5gwuz/,
  )
  await expect(page.getByText(/2026-11-25/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save as watchlist' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save 0 leads' })).toHaveCount(0)
})

test('opens the last watchlist result and shortlists it without repeating the search', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Search criteria').fill('Dental clinics in Manchester with phone booking')
  await page.getByRole('button', { name: 'Search leads' }).click()
  await page.getByRole('button', { name: 'Save as watchlist' }).click()
  await page.waitForURL('**/#watchlists')
  let searchCalls = 0
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/search') searchCalls++
  })
  await page.getByRole('button', { name: 'Open results' }).click()
  await expect(page.getByText(/1 new at last run/)).toBeVisible()
  await page.getByRole('button', { name: 'Save 1 lead' }).click()
  await expect(page.getByRole('heading', { name: 'Leads', exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Manchester Dental Practice', exact: true }),
  ).toBeVisible()
  expect(searchCalls).toBe(0)
})

test('runs an explicit Hunter lookup from Connections on a narrow viewport', async ({ page }) => {
  let connected = false
  let lookups = 0
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/research/email-connection', async (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual({ key: 'fixture-key' })
      connected = true
    }
    await route.fulfill({ json: { provider: connected ? 'Hunter' : null } })
  })
  await page.route('**/api/research/work-email', async (route) => {
    lookups++
    expect(route.request().postDataJSON()).toEqual({
      name: 'Dana Cole',
      domain: 'example.org',
      maxLookups: 1,
    })
    await route.fulfill({
      json: {
        name: 'Dana Cole',
        domain: 'example.org',
        status: 'valid',
        email: 'dana.cole@example.org',
      },
    })
  })
  await page.goto('/#connections')
  const panel = page.getByRole('region', { name: 'Work email lookup' })
  await panel.getByLabel('Hunter API key').fill('fixture-key')
  await panel.getByRole('button', { name: 'Connect Hunter', exact: true }).click()
  await panel.getByLabel('Full name').fill('Dana Cole')
  await panel.getByLabel('Employer domain').fill('example.org')
  expect(lookups).toBe(0)
  await panel.getByRole('button', { name: 'Find work email', exact: true }).click()
  await expect(panel.getByRole('status')).toContainText('Hunter verified dana.cole@example.org')
  expect(lookups).toBe(1)
  const viewport = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    contentWidth: document.documentElement.scrollWidth,
  }))
  expect(viewport.contentWidth).toBeLessThanOrEqual(viewport.width)
})

test('enriches a named lead from research results without entering contact details again', async ({
  page,
}) => {
  const lead = {
    id: 'employer-person',
    name: 'Dana Cole',
    kind: 'Head of Marketing',
    market: 'London',
    employerDomain: 'example.org',
    address: '',
    checked: '2026-11-26',
    source: 'https://example.org/team',
    signal: 'Employer staff roster',
  }
  let lookups = 0
  await page.route('**/api/search', (route) =>
    route.fulfill({
      json: {
        mode: 'web',
        rows: [lead],
        screened: 1,
        warnings: [],
        sources: [],
        criteria: { market: 'London', category: 'Head of Marketing', contact: 'Any' },
      },
    }),
  )
  await page.route('**/api/research/work-email', async (route) => {
    lookups++
    expect(route.request().postDataJSON()).toEqual({ leadId: lead.id, maxLookups: 1 })
    await route.fulfill({
      json: {
        status: 'valid',
        lead: {
          ...lead,
          email: 'dana.cole@example.org',
          workEmail: { provider: 'Hunter', checked: '2026-11-26', provenance: 'inferred' },
        },
      },
    })
  })
  await page.goto('/')
  await page
    .getByLabel('Search criteria')
    .fill('List heads of marketing at fintech companies in London')
  await page.getByRole('button', { name: 'Search leads' }).click()
  const row = page.getByRole('row').filter({ hasText: lead.name })
  await row.getByRole('button', { name: lead.name }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('A lookup may use credits.')
  expect(lookups).toBe(0)
  await dialog.getByRole('button', { name: 'Find work email' }).click()
  await expect(dialog.getByRole('link', { name: 'dana.cole@example.org' })).toHaveAttribute(
    'href',
    'mailto:' + encodeURIComponent('dana.cole@example.org'),
  )
  await expect(dialog).toContainText('Verified by Hunter')
  await expect(dialog.getByRole('link', { name: 'Open source' })).toHaveAttribute(
    'href',
    lead.source,
  )
  await dialog.getByRole('button', { name: 'Close evidence' }).click()
  await row.getByRole('button', { name: lead.name }).click()
  await expect(dialog).toContainText('Verified by Hunter')
  expect(lookups).toBe(1)
})

test('runs a capped batch for selected named leads and shows partial results', async ({ page }) => {
  const base = {
    kind: 'Head of Marketing',
    market: 'London',
    employerDomain: 'example.org',
    address: '',
    checked: '2026-11-26',
    source: 'https://example.org/team',
    signal: 'Staff roster',
  }
  const first = { ...base, id: 'dana', name: 'Dana Cole' }
  const second = { ...base, id: 'ari', name: 'Ari Lane' }
  let requests = 0
  await page.route('**/api/search', (route) =>
    route.fulfill({
      json: {
        mode: 'web',
        rows: [first, second],
        screened: 2,
        warnings: [],
        sources: [],
        criteria: { market: 'London', category: 'Head of Marketing', contact: 'Any' },
      },
    }),
  )
  await page.route('**/api/research/work-email/batch', async (route) => {
    requests++
    expect(route.request().postDataJSON()).toEqual({ leadIds: ['dana', 'ari'], maxLookups: 1 })
    await route.fulfill({
      json: {
        attempted: 1,
        remaining: 1,
        outcomes: [
          {
            id: 'dana',
            status: 'valid',
            lead: {
              ...first,
              email: 'dana.cole@example.org',
              workEmail: { provider: 'Hunter', checked: '2026-11-26', provenance: 'inferred' },
            },
          },
        ],
      },
    })
  })
  await page.goto('/')
  await page
    .getByLabel('Search criteria')
    .fill('List heads of marketing at fintech companies in London')
  await page.getByRole('button', { name: 'Search leads' }).click()
  await page.getByRole('button', { name: 'Find work emails (2)' }).click()
  const review = page.getByRole('dialog', { name: 'Find work emails' })
  await expect(review).toContainText('may use credits')
  expect(requests).toBe(0)
  await review.getByLabel('Maximum Hunter lookups').fill('1')
  await review.getByRole('button', { name: 'Run email lookup' }).click()
  await expect(review.getByRole('status')).toContainText(
    '1 verified · 1 lookup attempted · 1 not reached',
  )
  const exportStarted = page.waitForEvent('download')
  await review.getByRole('button', { name: 'Export verified leads' }).click()
  const exported = await exportStarted
  const csv = await readFile((await exported.path())!, 'utf8')
  expect(exported.suggestedFilename()).toBe('nicehunch-leads.csv')
  expect(csv).toContain('"Work email verification provider"')
  expect(csv).toContain('"Hunter","2026-11-26","inferred"')
  expect(csv).toContain('"https://example.org/team"')
  expect(csv).toContain('"dana.cole@example.org"')
  expect(csv).not.toContain('Ari Lane')
  await review.getByRole('button', { name: 'Done' }).click()
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: 'Dana Cole' })
      .getByRole('link', { name: 'Email dana.cole@example.org' }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Find work emails (1)' })).toBeVisible()
  expect(requests).toBe(1)
})

test('filters and exports verified work email separately from public email', async ({ page }) => {
  const common = {
    market: 'London',
    address: '',
    kind: 'Head of Marketing',
    source: 'https://example.org/team',
    checked: '2026-11-26',
    signal: 'Staff listing',
  }
  await page.route('**/api/leads', (route) =>
    route.fulfill({
      json: [
        {
          ...common,
          id: 'verified',
          name: 'Dana Cole',
          email: 'dana.cole@example.org',
          employerDomain: 'example.org',
          workEmail: { provider: 'Hunter', checked: '2026-11-26', provenance: 'inferred' },
        },
        { ...common, id: 'public', name: 'Ari Lane', email: 'ari.lane@example.org' },
      ],
    }),
  )
  await page.goto('/#leads')
  const filter = page.getByRole('combobox', { name: 'Contact filter' })
  await filter.click()
  await page.getByRole('option', { name: 'Verified work email' }).click()
  await expect(page.getByRole('button', { name: 'Dana Cole' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ari Lane' })).toHaveCount(0)
  const exportStarted = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV' }).click()
  const csv = await readFile((await (await exportStarted).path())!, 'utf8')
  expect(csv).toContain('dana.cole@example.org')
  expect(csv).not.toContain('ari.lane@example.org')
  await filter.click()
  await page.getByRole('option', { name: 'Public email', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Ari Lane' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Dana Cole' })).toHaveCount(0)
})

test('expands a supported employer search only on request', async ({ page }) => {
  const prompt = 'List heads of marketing at fintech companies in London'
  const modes: (string | undefined)[] = []
  await page.route('**/api/search', async (route) => {
    const input = route.request().postDataJSON()
    expect(input.prompt).toBe(prompt)
    modes.push(input.companySource)
    const hunter = input.companySource === 'hunter'
    await route.fulfill({
      json: {
        mode: 'web',
        screened: hunter ? 2 : 1,
        warnings: [],
        sources: [],
        criteria: { market: 'London', category: 'Head of Marketing', contact: 'Any' },
        ...(hunter ? {} : { canExpandCompanies: 'London, GB' }),
        rows: hunter
          ? [
              {
                id: 'dana',
                name: 'Dana Cole',
                kind: 'Head of Marketing',
                market: 'London',
                address: '',
                employerDomain: 'example.org',
                checked: '2026-11-26',
                source: 'https://example.org/team',
                signal: 'Employer staff page',
              },
            ]
          : [],
      },
    })
  })
  await page.goto('/')
  await page.getByLabel('Search criteria').fill(prompt)
  await page.getByRole('button', { name: 'Search leads' }).click()
  const expand = page.getByRole('button', { name: 'Expand companies with Hunter · London, GB' })
  await expect(expand).toBeVisible()
  expect(modes).toEqual([undefined])
  await expand.click()
  await expect(page.getByRole('button', { name: 'Dana Cole' })).toBeVisible()
  await expect(expand).toHaveCount(0)
  expect(modes).toEqual([undefined, 'hunter'])
})
