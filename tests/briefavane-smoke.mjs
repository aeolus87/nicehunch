import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const base = process.env.BRIEFAVANE_TEST_URL ?? 'http://127.0.0.1:4173'
const browser = await chromium.launch({
  ...(process.env.BRIEFAVANE_CHROMIUM ? { executablePath: process.env.BRIEFAVANE_CHROMIUM } : {}),
  headless: true,
})
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base)
  await page.getByRole('heading', { name: 'Find your next leads' }).waitFor()
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  await page.getByLabel('Search criteria').fill('Dental clinics in Manchester with phone booking')
  await page.getByRole('button', { name: 'Search leads' }).click()
  await page.getByRole('heading', { name: 'Search results' }).waitFor()
  await page.getByRole('button', { name: 'Manchester Dental Practice', exact: true }).click()
  await page.getByRole('link', { name: 'Open source' }).waitFor()
  await page.getByRole('button', { name: 'Close evidence' }).click()
  await page.getByRole('button', { name: 'Ask NiceHunch' }).click()
  await page.getByRole('button', { name: 'Public email', exact: true }).click()
  await page.getByText('1 matching businesses in this view.').waitFor()
  await page.getByRole('button', { name: 'Close assistant' }).click()
  await page.getByRole('button', { name: 'Save 1 lead' }).click()
  await page.getByRole('heading', { name: 'Leads', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Manchester Dental Practice', exact: true }).click()
  await page.getByLabel('Notes', { exact: true }).fill('Smoke-test note')
  await page.getByRole('button', { name: 'Save note' }).click()
  await page.getByText('Lead updated.').waitFor()
  await page.getByRole('button', { name: 'Close evidence' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV' }).click()
  assert.equal((await download).suggestedFilename(), 'nicehunch-leads.csv')
  await page.getByRole('link', { name: 'Reports', exact: true }).click()
  await page.getByRole('heading', { name: 'Research reports', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Outreach', exact: true }).click()
  await page.getByRole('heading', { name: 'Outreach conversion funnel' }).waitFor()
  await page.getByRole('button', { name: 'Usage & cost', exact: true }).click()
  await page.getByRole('heading', { name: 'Weekly usage' }).waitFor()
  await page.getByTitle('Switch between sample reports and workspace reports').click()
  await page.getByRole('button', { name: 'Outreach', exact: true }).click()
  await page.getByRole('heading', { name: 'Current lead stages' }).waitFor()

  const other = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
  const mobile = await other.newPage()
  await mobile.goto(base)
  await mobile.getByRole('heading', { name: 'Find your next leads' }).waitFor()
  assert.equal(
    await mobile.locator('.shell').evaluate((el) => Math.round(el.getBoundingClientRect().height)),
    844,
  )
  assert.equal(
    await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  )
  await mobile.getByRole('button', { name: 'Open navigation' }).click()
  await mobile.getByRole('link', { name: 'Leads', exact: true }).click()
  await mobile.getByText('0 businesses saved in this workspace.').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Desktop search, evidence, assistant, notes, CSV, reports and mobile viewport/session isolation passed.',
  )
} finally {
  await browser.close()
}
