import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
const base = process.env.BRIEFAVANE_TEST_URL ?? 'http://127.0.0.1:4173'
const browser = await chromium.launch({
  executablePath: process.env.BRIEFAVANE_CHROMIUM || undefined,
})
try {
  const ctx = await browser.newContext(),
    page = await ctx.newPage()
  let calls = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/interpret')) calls++
  })
  await page.goto(base)
  await page.getByRole('button', { name: 'Set up workspace' }).click()
  for (const kind of ['Clients', 'Projects', 'Grants & donations']) {
    await page.getByRole('button', { name: kind, exact: true }).click()
    assert.equal(
      await page.getByRole('button', { name: kind, exact: true }).getAttribute('aria-pressed'),
      'true',
    )
    await page.getByRole('button', { name: 'Edit brief' }).click()
  }
  await page.getByRole('button', { name: 'Sponsors', exact: true }).click()
  await page.getByRole('button', { name: 'Both', exact: true }).click()
  await page.getByText('Edit search details', { exact: true }).click()
  await page.getByLabel('Target market').fill('Cebu')
  await page.getByRole('button', { name: 'Save workspace goal' }).click()
  await page.getByText('Workspace goal saved.').waitFor()
  assert.equal(calls, 0)
  await page.reload()
  await page.getByRole('button', { name: 'Workspace goal · Sponsors' }).click()
  assert.equal(await page.getByLabel('Target market').inputValue(), 'Cebu')
  await page.getByRole('button', { name: 'Edit brief' }).click()
  await page.getByLabel('Your brief').fill('Find cafes in Manchester')
  await page.getByRole('button', { name: 'Review brief' }).click()
  await page.getByRole('button', { name: 'Search once' }).click()
  await page.getByRole('heading', { name: 'Search results' }).waitFor()
  assert.equal(calls, 1)
  const current = await (await ctx.request.get(base + '/api/workspace')).json()
  assert.equal(current.goal.kind, 'Sponsors')
  const fresh = await browser.newContext()
  assert.equal((await (await fresh.request.get(base + '/api/workspace')).json()).goal, undefined)
  await page.goto(base + '/#chat')
  await page.getByRole('button', { name: 'Workspace goal · Sponsors' }).click()
  await page.getByRole('button', { name: 'Remove saved goal' }).click()
  await page.getByText('Saved goal removed.').waitFor()
  assert.equal((await (await ctx.request.get(base + '/api/workspace')).json()).goal, undefined)
  console.log('Preset, interpretation, persistence, search once, isolation and removal passed.')
} finally {
  await browser.close()
}
