import { test, expect } from '@playwright/test'

test('searches the catalog from the production app', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Briefavane')
  await page.getByLabel('Search criteria').fill('Cafés in Manchester')
  await page.getByRole('button', { name: 'Search leads' }).click()
  await expect(page.getByRole('heading', { name: 'Search results' })).toBeVisible()
  await expect(page.getByText(/Saved catalog.*screened/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'View source' }).first()).toBeVisible()
})
