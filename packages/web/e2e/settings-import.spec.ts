import { expect, test } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// S15 (D167, D196, D197): an engine that starts with nothing saved takes a settings export on
// the board, a board's workflow going into another board, and saves the parts picked back out.

test('a fresh instance takes an import, and starts again on the file it takes', async ({
  page,
  request,
}) => {
  await page.goto('/')
  await expect(page.getByRole('region', { name: /^Imported/ })).toHaveCount(0)

  // Someone's export: this one's own, with a station, a second board and a poll interval of
  // their own.
  const file = (await (await request.get('/api/settings/export')).json()) as {
    instance?: unknown
    agents?: unknown
    boards: { id: string; name: string }[]
    flows: Record<string, { flow: { workflow: { statuses: object[] } } }>
  }
  file.flows['main']!.flow.workflow.statuses.push({ id: 'imported' })
  file.boards.push({ id: 'ops', name: 'Ops' })
  file.instance = { poll: { intervalSeconds: 8 } }
  const path = join(mkdtempSync(join(tmpdir(), 'souzu-import-')), 'souzu-settings.json')
  writeFileSync(path, JSON.stringify(file))

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Import settings' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import settings' })
  await dialog.getByLabel('Settings file').setInputFiles(path)
  await expect(dialog.getByRole('checkbox', { name: 'General' })).toBeChecked()
  const main = dialog.getByRole('group', { name: 'Board Main' })
  await expect(main.getByRole('checkbox', { name: 'Workflow' })).toBeChecked()
  await main.getByRole('checkbox', { name: /^Tracker/ }).uncheck()
  // Ops is a board only once Boards, with the file's list, is picked.
  await dialog.getByRole('checkbox', { name: /^Boards/ }).uncheck()
  await main.getByRole('combobox', { name: 'Import Main into' }).click()
  await expect(page.getByRole('option', { name: 'Ops' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await dialog.getByRole('checkbox', { name: /^Boards/ }).check()
  await main.getByRole('combobox', { name: 'Import Main into' }).click()
  await page.getByRole('option', { name: 'Ops' }).click()
  await dialog.getByRole('button', { name: 'Import' }).click()

  // Main's workflow went into Ops; Main kept its own.
  await expect(page.getByRole('button', { name: 'Board', exact: true })).toBeVisible({
    timeout: 20_000,
  })
  await expect(page.getByRole('region', { name: /^To Do/ })).toBeVisible()
  await expect(page.getByRole('region', { name: /^Imported/ })).toHaveCount(0)
  await page.goto('/?board=ops')
  await expect(page.getByRole('region', { name: /^Imported/ })).toBeVisible()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'General' }).click()
  await expect(
    page.getByRole('dialog', { name: 'General' }).getByLabel('Poll every (seconds)'),
  ).toHaveValue('8')
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('button', { name: 'Cancel' })
    .click()

  // What it now runs on comes back out of Export settings, without the part left unpicked.
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Export settings' }).click()
  const exporting = page.getByRole('dialog', { name: 'Export settings' })
  await expect(exporting.getByRole('checkbox', { name: 'General' })).toBeChecked()
  await exporting.getByRole('checkbox', { name: /^Agents/ }).click()
  const download = page.waitForEvent('download')
  await exporting.getByRole('button', { name: 'Download' }).click()
  const saved = await download
  expect(saved.suggestedFilename()).toBe('souzu-settings.json')
  const exported = JSON.parse(readFileSync(await saved.path(), 'utf8')) as typeof file
  expect(exported.instance).toEqual({ poll: { intervalSeconds: 8 } })
  expect(exported.flows['ops']!.flow.workflow.statuses).toContainEqual({ id: 'imported' })
  expect(exported.flows['main']!.flow.workflow.statuses).not.toContainEqual({ id: 'imported' })
  expect(exported.agents).toBeUndefined()
})
