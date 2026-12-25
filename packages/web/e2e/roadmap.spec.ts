import { expect, test, type APIRequestContext } from '@playwright/test'

// D208: the roadmap draws what the API wrote, grouped by category, on the unit the reader picks.
const day = (offset: number): string => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function send<T>(
  request: APIRequestContext,
  method: 'post' | 'patch' | 'put',
  path: string,
  data: unknown,
): Promise<T> {
  const res = await request[method](`/api/boards/main${path}`, { data })
  expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBe(true)
  return (await res.json()) as T
}

test('the roadmap draws each epic’s phases by category, today and holidays, on the unit picked', async ({
  page,
  request,
}) => {
  const stamp = Date.now()
  const epic = await send<{ ref: string }>(request, 'post', '/epics', { title: `SMS ${stamp}` })
  const category = await send<{ id: string }>(request, 'post', '/roadmap/categories', {
    name: `Journey ${stamp}`,
  })
  await send(request, 'patch', `/roadmap/epics/${epic.ref}`, { tag: 'MVP', category: category.id })
  await send(request, 'post', '/roadmap/phases', {
    epic: epic.ref,
    type: 'research',
    start: day(-20),
    end: day(-4),
  })
  await send(request, 'post', '/roadmap/phases', {
    epic: epic.ref,
    type: 'dev',
    start: day(-3),
    end: day(10),
  })
  const read = (await (await request.get('/api/boards/main/roadmap')).json()) as {
    version?: number
    settings: object
  }
  await send(request, 'put', '/roadmap/settings', {
    version: read.version,
    settings: {
      ...read.settings,
      holidays: [{ name: `Break ${stamp}`, start: day(1), end: day(2) }],
    },
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'View' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Roadmap' }).click()
  await expect(page).toHaveURL(/view=roadmap/)
  const group = page.getByRole('group', { name: `Journey ${stamp}` })
  const row = group.getByRole('row', { name: `SMS ${stamp}` })
  await expect(row.getByText('MVP')).toBeVisible()
  await expect(row.getByRole('img', { name: /^Research / })).toBeVisible()
  const dev = row.getByRole('img', { name: /^Dev / })
  await expect(dev).toBeVisible()
  await expect(page.getByText(`Break ${stamp}`)).toBeVisible()
  // This week's column counts the epic in Dev.
  const thisWeek = page.locator('span.text-primary').first()
  const label = (await thisWeek.textContent())?.trim() ?? ''
  const count = page.getByRole('row', { name: 'Dev at once' }).getByRole('cell', {
    name: new RegExp(`^${label}: [1-9]`),
  })
  await expect(count).toBeVisible()

  // A wide window gets more columns, not a blank strip past the last one.
  await page.setViewportSize({ width: 2400, height: 900 })
  const frame = page.getByRole('region', { name: 'Roadmap' })
  await expect(async () => {
    const edge = await frame.evaluate((el) => {
      const axis = el.querySelector(':scope > div') as HTMLElement
      return el.getBoundingClientRect().right - axis.getBoundingClientRect().right
    })
    expect(edge).toBeLessThan(80)
  }).toPass()
  await page.screenshot({ path: 'test-results/roadmap.png' })
  await page.setViewportSize({ width: 1280, height: 720 })

  // A month is wider per column, and the pick stays after a reload.
  const weekWidth = (await dev.boundingBox())?.width ?? 0
  await page.getByRole('button', { name: 'Month' }).click()
  await expect(page.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true')
  expect((await dev.boundingBox())?.width ?? 0).toBeLessThan(weekWidth)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true')
  await expect(row.getByRole('img', { name: /^Dev / })).toBeVisible()

  // D210: a row per phase as CSV and as a table to paste, and the page drawn as a file.
  const exported = async (item: string): Promise<string> => {
    await page.getByRole('button', { name: 'Export' }).click()
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: item }).click(),
    ])
    const path = await file.path()
    const { readFile } = await import('node:fs/promises')
    return readFile(path, 'utf8')
  }
  const csv = await exported('Download CSV')
  expect(csv).toContain('Category,Epic,Title,Tag,Phase,Start,End')
  expect(csv).toContain(`Journey ${stamp},${epic.ref},SMS ${stamp},MVP,Dev,${day(-3)},${day(10)}`)
  const html = await exported('Export HTML')
  expect(html).toContain(`SMS ${stamp}`)
  expect(html).toContain('By month')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: 'Copy as table' }).click()
  await expect(page.getByText('Copied', { exact: true })).toBeVisible()
  const pasted = await page.evaluate(() => navigator.clipboard.readText())
  expect(pasted.split('\n')).toContain(
    [`Journey ${stamp}`, epic.ref, `SMS ${stamp}`, 'MVP', 'Research', day(-20), day(-4)].join('\t'),
  )
})

// D209: an admin plans on the page itself, and takes a change back with Undo.
test('a person plans an epic on the roadmap by clicking and dragging, and undoes a change', async ({
  page,
  request,
}) => {
  const stamp = Date.now()
  const name = `Billing ${stamp}`
  await page.goto('/?view=roadmap')
  await page.getByRole('button', { name: 'Epic', exact: true }).click()
  await page.getByRole('textbox', { name: 'New epic' }).fill(name)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const row = page.getByRole('row', { name })
  await expect(row).toBeVisible()

  // A click on an empty spot adds nothing; dragging across one adds a phase of the first type
  // over the days crossed.
  const track = row.getByLabel(`Timeline of ${name}`)
  const box = (await track.boundingBox())!
  await track.click({ position: { x: 600, y: box.height / 2 } })
  const startOf = async () => {
    const map = (await (await request.get('/api/boards/main/roadmap')).json()) as {
      epics: { title: string; phases: { start: string; end: string; type: string }[] }[]
    }
    return map.epics.find((e) => e.title === name)?.phases[0]
  }
  expect(await startOf()).toBeUndefined()
  await page.mouse.move(box.x + 600, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 650, box.y + box.height / 2, { steps: 4 })
  await page.mouse.move(box.x + 600 + 2 * 64 - 4, box.y + box.height / 2, { steps: 4 })
  await page.mouse.up()
  const phase = row.getByRole('img', { name: /^Research / })
  await expect(phase).toBeVisible()
  const before = (await startOf())!
  const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000
  // About two weeks: where the press fell within its first day decides the last.
  expect([13, 14]).toContain(days(before.start, before.end))

  // Dragged a week to the right, it starts a week later.
  const bar = (await phase.boundingBox())!
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2)
  await page.mouse.down()
  await page.mouse.move(bar.x + bar.width / 2 + 32, bar.y + bar.height / 2, { steps: 4 })
  await page.mouse.move(bar.x + bar.width / 2 + 64, bar.y + bar.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => (await startOf())?.start).not.toBe(before.start)
  const moved = (await startOf())!
  expect(days(before.start, moved.start)).toBe(7)
  expect(days(moved.start, moved.end)).toBe(days(before.start, before.end))

  // Picked, it changes type; Undo takes that back and Redo makes it again.
  await row.getByRole('img', { name: /^Research / }).click()
  const toolbar = page.getByRole('toolbar', { name: 'Selected phase' })
  await toolbar.getByRole('combobox', { name: 'Phase type' }).click()
  await page.getByRole('option', { name: 'Dev' }).click()
  await expect(row.getByRole('img', { name: /^Dev / })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(row.getByRole('img', { name: /^Research / })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(row.getByRole('img', { name: /^Dev / })).toBeVisible()

  // The tag is picked from the list.
  await row.getByRole('button', { name: `Tag of ${name}: none` }).click()
  await page.getByRole('menuitemcheckbox', { name: 'MMP' }).click()
  await expect(row.getByRole('button', { name: `Tag of ${name}: MMP` })).toBeVisible()

  // Dragged onto a new category, the epic is in it.
  const category = `Payments ${stamp}`
  await page.getByRole('button', { name: 'Category', exact: true }).click()
  await page.getByRole('textbox', { name: 'New category' }).fill(category)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const group = page.getByRole('group', { name: category })
  await expect(group).toBeVisible()
  // Moved up a place among the categories, and back with Undo.
  const order = () =>
    page
      .getByRole('region', { name: 'Roadmap' })
      .getByRole('group')
      .evaluateAll((gs) => gs.map((g) => g.getAttribute('aria-label')))
  const was = (await order()).indexOf(category)
  // Over the category just after itself it would stay put: no line; one further, a line.
  if (was > 0) {
    const names = await order()
    const prev = page.getByRole('group', { name: names[was - 1] ?? '' })
    const line = page.getByRole('region', { name: 'Roadmap' }).locator('.h-0\\.5.bg-primary')
    const drag = await page.evaluateHandle(() => new DataTransfer())
    const over = async (target: typeof prev, upper: boolean) => {
      const r = (await target.boundingBox())!
      await target.dispatchEvent('dragover', {
        dataTransfer: drag,
        clientX: r.x + 100,
        clientY: upper ? r.y + 4 : r.y + r.height - 4,
      })
    }
    await prev
      .getByLabel(`Drag ${names[was - 1]}`)
      .dispatchEvent('dragstart', { dataTransfer: drag })
    await over(group, true)
    await expect(line).toHaveCount(0)
    await over(group, false)
    await expect(line).toHaveCount(1)
    await prev.getByLabel(`Drag ${names[was - 1]}`).dispatchEvent('dragend', { dataTransfer: drag })
    await expect(line).toHaveCount(0)
  }
  if (was > 0) {
    const above = page.getByRole('group', { name: (await order())[was - 1] ?? '' })
    await group.getByLabel(`Drag ${category}`).dragTo(above, { targetPosition: { x: 100, y: 4 } })
    await expect.poll(async () => (await order()).indexOf(category)).toBe(was - 1)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(async () => (await order()).indexOf(category)).toBe(was)
  }
  await row.getByLabel(`Drag ${name}`).dragTo(group.getByText(category, { exact: true }))
  await expect(group.getByRole('row', { name })).toBeVisible()
  // A second one dropped on the lower half of the first lands after it, on the upper half before.
  const second = `Refunds ${stamp}`
  await page.getByRole('button', { name: 'Epic', exact: true }).click()
  await page.getByRole('textbox', { name: 'New epic' }).fill(second)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const titles = () =>
    group.getByRole('row').evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-label')))
  const first = group.getByRole('row', { name })
  const height = (await first.boundingBox())!.height
  await page
    .getByRole('row', { name: second })
    .getByLabel(`Drag ${second}`)
    .dragTo(first, { targetPosition: { x: 100, y: height - 4 } })
  await expect.poll(titles).toEqual([name, second])
  await group
    .getByRole('row', { name: second })
    .getByLabel(`Drag ${second}`)
    .dragTo(first, { targetPosition: { x: 100, y: 4 } })
  await expect.poll(titles).toEqual([second, name])

  // Opened, it lists the items under it; one opens its card.
  const ref = (
    (await (await request.get('/api/boards/main/epics')).json()) as {
      epics: { ref: string; title: string }[]
    }
  ).epics.find((e) => e.title === name)!.ref
  const item = (await (
    await request.post('/api/boards/main/items', { data: { title: `Invoice ${stamp}`, body: '' } })
  ).json()) as { ref: string }
  await request.put(`/api/boards/main/items/${item.ref}/epic`, { data: { epic: ref } })
  await group.getByRole('button', { name: `Open ${name}` }).click()
  await group.getByRole('button', { name: new RegExp(`Invoice ${stamp}`) }).click()
  await expect(page.getByRole('dialog')).toContainText(`Invoice ${stamp}`)
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()

  // The settings pick a colour by its swatch and add a tag.
  await page.getByRole('button', { name: 'Roadmap settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Roadmap settings' })
  await settings.getByRole('button', { name: 'Colour of Dev: Indigo' }).click()
  await page
    .getByRole('radiogroup', { name: 'Colours' })
    .getByRole('radio', { name: 'Rose' })
    .click()
  await expect(settings.getByRole('button', { name: 'Colour of Dev: Rose' })).toBeVisible()
  await settings.getByRole('textbox', { name: 'Tags' }).fill('MLP')
  await settings.getByRole('textbox', { name: 'Tags' }).press('Enter')
  await settings.screenshot({ path: 'test-results/roadmap-settings.png' })
  await settings.getByRole('button', { name: 'Save' }).click()
  await expect(settings).toBeHidden()
  const saved = (await (await request.get('/api/boards/main/roadmap')).json()) as {
    settings: { tags: string[]; phaseTypes: { id: string; colour: string }[] }
  }
  expect(saved.settings.tags).toContain('MLP')
  expect(saved.settings.phaseTypes.find((t) => t.id === 'dev')?.colour).toBe('rose')

  // Deleting the phase empties the row.
  await group.getByRole('img', { name: /^Dev / }).click()
  await toolbar.getByRole('button', { name: 'Delete' }).click()
  await expect(group.getByRole('img')).toHaveCount(0)
})
