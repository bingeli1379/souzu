import { expect, test } from '@playwright/test'

// S15 (D167): an engine started with --import, the way a container takes its settings.
test('an instance started with --import runs on the file from the first page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('region', { name: /^Seeded/ })).toBeVisible()
  await expect(page.getByText(/^New here\?/)).toHaveCount(0)
})
