import { expect, test } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// S15 (D167): an engine that starts with nothing saved takes a settings export on the board.

test('a fresh instance offers an import, and starts again on the file it takes', async ({
  page,
  request,
}) => {
  await page.goto('/')
  const offer = page.getByText(/^New here\?/)
  await expect(offer).toBeVisible()
  await expect(page.getByRole('region', { name: /^Imported/ })).toHaveCount(0)

  // Someone's export: this one's own, with a station and a poll interval of their own.
  const file = (await (await request.get('/api/settings/export')).json()) as {
    instance?: unknown
    boards: { flow: { workflow: { statuses: object[] } } }[]
  }
  file.boards[0]!.flow.workflow.statuses.push({ id: 'imported' })
  file.instance = { poll: { intervalSeconds: 8 } }
  const path = join(mkdtempSync(join(tmpdir(), 'souzu-import-')), 'souzu-settings.json')
  writeFileSync(path, JSON.stringify(file))

  await page.getByRole('button', { name: 'Import a file' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import settings' })
  await dialog.getByLabel('Settings file').setInputFiles(path)
  await expect(dialog.getByRole('checkbox', { name: 'General' })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: 'Main: workflow' })).toBeChecked()
  await dialog.getByRole('button', { name: 'Import' }).click()

  await expect(page.getByRole('region', { name: /^Imported/ })).toBeVisible({ timeout: 20_000 })
  await expect(offer).toHaveCount(0)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'General' }).click()
  await expect(
    page.getByRole('dialog', { name: 'General' }).getByLabel('Poll every (seconds)'),
  ).toHaveValue('8')
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('button', { name: 'Cancel' })
    .click()

  // What it now runs on comes back out of Export settings.
  await page.getByRole('button', { name: 'Settings' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Export settings' }).click()
  const saved = await download
  expect(saved.suggestedFilename()).toBe('souzu-settings.json')
  const exported = JSON.parse(readFileSync(await saved.path(), 'utf8')) as typeof file
  expect(exported.instance).toEqual({ poll: { intervalSeconds: 8 } })
  expect(exported.boards[0]!.flow.workflow.statuses).toContainEqual({ id: 'imported' })
})
