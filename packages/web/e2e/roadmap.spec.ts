import { expect, test, type APIRequestContext } from '@playwright/test'
import { addBoard, removeBoard } from './own-board'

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
  board = 'main',
): Promise<T> {
  const res = await request[method](`/api/boards/${board}${path}`, { data })
  expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBe(true)
  return (await res.json()) as T
}

test('the roadmap draws each epic’s phases by category, today and holidays, on the unit picked', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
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
  // Named above the axis, centred on its days, and listed under the roadmap.
  await expect(page.getByLabel('Holidays and today').getByText(`Break ${stamp}`)).toBeVisible()
  await expect(page.getByText(`Break ${stamp} (`)).toBeVisible()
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
  // Drawn to the day: Research ends where Dev, which starts the day after, begins. On a phone it
  // scrolls in its own box, open at today.
  const sent = await page.context().newPage()
  await sent.setViewportSize({ width: 360, height: 740 })
  await sent.setContent(html)
  const sentRow = sent.locator('.row', { hasText: `SMS ${stamp}` })
  const [sentResearch, sentDev] = await Promise.all([
    sentRow.locator('.bar', { hasText: 'Research' }).boundingBox(),
    sentRow.locator('.bar', { hasText: 'Dev' }).boundingBox(),
  ])
  expect((sentResearch?.x ?? 0) + (sentResearch?.width ?? 0)).toBeCloseTo(sentDev?.x ?? 0, 0)
  await expect(sent.locator('.now-label')).toBeInViewport()
  expect(await sent.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await sent.close()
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
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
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

// R4: on a Jira board the epic's span, tag and category live in Jira too.
test('a Jira epic follows its phases, and its phases follow it moved in Jira (R4)', async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name !== 'jira', 'plans an epic in Jira')
  const env = process.env
  const jira = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const res = await fetch(`${env['JIRA_BASE_URL']}/rest/api/3${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${env['JIRA_EMAIL']}:${env['JIRA_API_TOKEN']}`).toString('base64')}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(res.ok, `Jira ${method} ${path}: ${res.status}`).toBe(true)
    const text = await res.text()
    return (text === '' ? undefined : JSON.parse(text)) as T
  }
  const project = env['JIRA_TEST_PROJECT']
  const types = await jira<{ issueTypes: { id: string; hierarchyLevel: number }[] }>(
    'GET',
    `/project/${project}`,
  )
  const name = `Roadmap sync ${Date.now()}`
  const { key } = await jira<{ key: string }>('POST', '/issue', {
    fields: {
      project: { key: project },
      issuetype: { id: types.issueTypes.find((t) => t.hierarchyLevel === 1)?.id },
      summary: name,
      labels: ['MVP'],
    },
  })
  const fields = await jira<{ id: string; untranslatedName?: string; name: string }[]>(
    'GET',
    '/field',
  )
  const start = fields.find((f) => (f.untranslatedName ?? f.name) === 'Start date')?.id ?? ''
  const plan = async () =>
    (
      await jira<{ fields: Record<string, unknown> }>(
        'GET',
        `/issue/${key}?fields=duedate,labels,${start}`,
      )
    ).fields
  try {
    // Two phases in souzu: the epic's bar in Jira runs from the first day to the last.
    await send(request, 'post', '/roadmap/phases', {
      epic: key,
      type: 'research',
      start: day(0),
      end: day(4),
    })
    await send(request, 'post', '/roadmap/phases', {
      epic: key,
      type: 'dev',
      start: day(7),
      end: day(20),
    })
    expect(await plan()).toMatchObject({ [start]: day(0), duedate: day(20) })

    // Someone drags the epic a week later in Jira: both phases go a week later.
    await jira('PUT', `/issue/${key}`, { fields: { [start]: day(7), duedate: day(27) } })
    await page.goto('/?view=roadmap')
    const row = page.getByRole('row', { name })
    await expect(row).toBeVisible()
    const read = (await (await request.get('/api/boards/main/roadmap')).json()) as {
      epics: { ref: string; tag?: string; phases: { start: string; end: string }[] }[]
    }
    const epic = read.epics.find((e) => e.ref === key)
    expect(epic?.phases.map((p) => [p.start, p.end])).toEqual([
      [day(7), day(11)],
      [day(14), day(27)],
    ])
    expect(epic?.tag).toBe('MVP')

    // The tag picked on the roadmap is the label in Jira.
    await row.getByRole('button', { name: `Tag of ${name}: MVP` }).click()
    await page.getByRole('menuitemcheckbox', { name: 'MMP' }).click()
    await expect(row.getByRole('button', { name: `Tag of ${name}: MMP` })).toBeVisible()
    await expect.poll(async () => (await plan())['labels']).toEqual(['MMP'])
  } finally {
    await jira('DELETE', `/issue/${key}`)
  }
})

// An item opened from the roadmap may be off the board, e.g. in the backlog: it is edited and
// moved where it is, and does not turn up on the board.
test('an item opened from the roadmap off the board is edited and moved where it is', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
  const stamp = Date.now()
  const epic = await send<{ ref: string }>(request, 'post', '/epics', { title: `Epic ${stamp}` })
  const item = await send<{ ref: string }>(request, 'post', '/items', {
    title: `Kept ${stamp}`,
    body: '',
    backlog: true,
  })
  await send(request, 'put', `/items/${item.ref}/epic`, { epic: epic.ref })

  await page.goto('/?view=roadmap')
  await page.getByRole('button', { name: `Open Epic ${stamp}` }).click()
  const opened = () => page.getByRole('button', { name: new RegExp(`^${item.ref}`) })
  await opened().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Edit' }).click()
  await dialog.getByLabel('Title').fill(`Renamed ${stamp}`)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText(`Renamed ${stamp}`)).toBeVisible()

  await dialog.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Move to' }).click()
  await page.getByRole('menuitem', { name: 'Refining', exact: true }).click()
  await expect(page.getByText(`${item.ref} moved to Refining`, { exact: true })).toBeVisible()
  const moved = (await (await request.get(`/api/boards/main/items/${item.ref}`)).json()) as {
    item: { status: string; title: string }
  }
  expect(moved.item).toMatchObject({ status: 'refining', title: `Renamed ${stamp}` })

  // Still in the backlog: the board does not show it, not even for a moment.
  await page.getByRole('button', { name: 'View' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Board' }).click()
  await expect(page.getByRole('region', { name: /^Refining/ })).toBeVisible()
  await expect(page.getByRole('article', { name: `Renamed ${stamp}` })).toHaveCount(0)
})

test('an item put under another epic from the roadmap goes to that one’s list', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
  const stamp = Date.now()
  const [from, to] = [`From ${stamp}`, `To ${stamp}`]
  const epic = await send<{ ref: string }>(request, 'post', '/epics', { title: from })
  await send(request, 'post', '/epics', { title: to })
  // Off the board, so nothing the board reads brings the change in.
  const item = await send<{ ref: string }>(request, 'post', '/items', {
    title: `Wanders ${stamp}`,
    body: '',
    backlog: true,
  })
  await send(request, 'put', `/items/${item.ref}/epic`, { epic: epic.ref })
  await page.goto('/?view=roadmap')
  await page.getByRole('button', { name: `Open ${from}` }).click()
  await page.getByRole('button', { name: `Open ${to}` }).click()
  const row = page.getByRole('button', { name: new RegExp(`^${item.ref}`) })
  const above = async () => (await row.boundingBox())?.y ?? 0
  const heading = page.getByRole('button', { name: new RegExp(`^(Open|Close) ${to}$`) })
  const toAt = async () => (await heading.boundingBox())?.y ?? 0
  await expect(row).toBeVisible()
  const below = (await above()) > (await toAt())
  await row.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Epic' }).click()
  await page.getByRole('option', { name: to }).click()
  await expect(
    dialog.getByRole('region', { name: 'Activity' }).getByRole('listitem').first(),
  ).toContainText(to)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(row).toHaveCount(1)
  expect((await above()) > (await toAt())).toBe(!below)
})

// D221: finished items are counted on their epic and its category.
test('an epic and its category say how many of their items are done', async ({ page, request }) => {
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
  const stamp = Date.now()
  const epic = await send<{ ref: string }>(request, 'post', '/epics', { title: `Count ${stamp}` })
  const category = await send<{ id: string }>(request, 'post', '/roadmap/categories', {
    name: `Counted ${stamp}`,
  })
  await send(request, 'patch', `/roadmap/epics/${epic.ref}`, { category: category.id })
  for (const title of ['one', 'two', 'three']) {
    const item = await send<{ ref: string }>(request, 'post', '/items', {
      title: `${title} ${stamp}`,
      body: '',
    })
    await send(request, 'put', `/items/${item.ref}/epic`, { epic: epic.ref })
    if (title === 'one')
      await send(request, 'post', `/items/${item.ref}/transition`, { from: 'to-do', to: 'done' })
  }
  await page.goto('/?view=roadmap')
  const group = page.getByRole('group', { name: `Counted ${stamp}` })
  await expect(
    group.getByRole('img', { name: `1 of 3 items done in Counted ${stamp}` }),
  ).toHaveText('1/3')
  await expect(group.getByRole('img', { name: `1 of 3 items done in Count ${stamp}` })).toHaveText(
    '1/3',
  )
})

// The rest is on boards of their own: what they do to the order and the settings would show in
// the tests above.
test('an epic dragged to another category goes back between its neighbours with Undo', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
  const board = await addBoard(request, 'Order')
  try {
    const category = async (name: string) =>
      (await send<{ id: string }>(request, 'post', '/roadmap/categories', { name }, board)).id
    const from = await category('From')
    await category('To')
    // Put in the category and nothing more: nobody has given them an order.
    for (const title of ['One', 'Two', 'Three']) {
      const { ref } = await send<{ ref: string }>(request, 'post', '/epics', { title }, board)
      await send(request, 'patch', `/roadmap/epics/${ref}`, { category: from }, board)
    }
    await page.goto(`/?board=${board}&view=roadmap`)
    const names = (group: string) =>
      page
        .getByRole('group', { name: group, exact: true })
        .getByRole('row')
        .evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-label')))
    await expect.poll(() => names('From')).toHaveLength(3)
    const was = await names('From')
    const last = was[2] ?? ''
    await page
      .getByLabel(`Drag ${last}`)
      .dragTo(page.getByRole('group', { name: 'To', exact: true }).getByText('To', { exact: true }))
    await expect.poll(() => names('To')).toEqual([last])
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => names('To')).toEqual([])
    await expect.poll(() => names('From')).toEqual(was)
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect.poll(() => names('To')).toEqual([last])
    await expect.poll(() => names('From')).toEqual(was.slice(0, 2))
  } finally {
    await removeBoard(request, board)
  }
})

test('keys pressed in a card open over the roadmap leave the phase behind it alone', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
  const board = await addBoard(request, 'Keys')
  try {
    const epic = await send<{ ref: string }>(request, 'post', '/epics', { title: 'Billing' }, board)
    const days = { start: day(-3), end: day(10) }
    await send(request, 'post', '/roadmap/phases', { epic: epic.ref, type: 'dev', ...days }, board)
    const item = await send<{ ref: string }>(
      request,
      'post',
      '/items',
      { title: 'Invoice', body: 'What it says' },
      board,
    )
    await send(request, 'put', `/items/${item.ref}/epic`, { epic: epic.ref }, board)
    await page.goto(`/?board=${board}&view=roadmap`)
    const row = page.getByRole('row', { name: 'Billing' })
    await page.getByRole('button', { name: 'Open Billing' }).click()
    const phase = row.getByRole('img', { name: /^Dev / })
    await phase.click()
    const toolbar = page.getByRole('toolbar', { name: 'Selected phase' })
    await expect(toolbar).toBeVisible()
    await page.getByRole('button', { name: /Invoice/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('What it says').click()
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Delete')
    // Long enough for a delete to have gone out and come back.
    await page.waitForTimeout(1_000)
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(phase).toBeVisible()
    // With nothing over the roadmap, the key is the roadmap's again.
    await expect(toolbar).toBeVisible()
    await page.keyboard.press('Backspace')
    await expect(phase).toHaveCount(0)
  } finally {
    await removeBoard(request, board)
  }
})

test('Reload in the roadmap settings shows what someone else saved, and a save keeps it', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
  const board = await addBoard(request, 'Settings')
  try {
    const read = async () =>
      (await (await request.get(`/api/boards/${board}/roadmap`)).json()) as {
        version?: number
        settings: { tags: string[]; holidays: { name: string }[] }
      }
    await page.goto(`/?board=${board}&view=roadmap`)
    await page.getByRole('button', { name: 'Roadmap settings' }).click()
    const dialog = page.getByRole('dialog', { name: 'Roadmap settings' })
    const tags = dialog.getByRole('textbox', { name: 'Tags' })
    await tags.fill('Mine')
    await tags.press('Enter')
    const { version, settings } = await read()
    const holidays = [{ name: 'Their break', start: day(1), end: day(2) }]
    await send(
      request,
      'put',
      '/roadmap/settings',
      { version, settings: { ...settings, holidays } },
      board,
    )
    const save = dialog.getByRole('button', { name: 'Save' })
    await save.click()
    // Behind the dialog the toast is hidden from roles, not from the mouse.
    await page.getByRole('button', { name: 'Reload', includeHidden: true }).click()
    await expect(dialog.getByLabel('Holiday name')).toHaveValue('Their break')
    await expect(dialog.getByText('Mine', { exact: true })).toHaveCount(0)
    await tags.fill('Later')
    await tags.press('Enter')
    await save.click()
    await expect(dialog).toBeHidden()
    const now = (await read()).settings
    expect(now.holidays).toMatchObject([{ name: 'Their break' }])
    expect(now.tags).toContain('Later')
  } finally {
    await removeBoard(request, board)
  }
})

test('the roadmap shows what an import or a saved tracker brought, and an import keeps Undo', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'a board that keeps its own cards')
  const board = await addBoard(request, 'Brought in')
  try {
    await send(request, 'post', '/epics', { title: 'Before' }, board)
    await page.goto(`/?board=${board}&view=roadmap`)
    const tag = page.getByRole('button', { name: /^Tag of Before: / })
    await tag.click()
    await page.getByRole('menuitemcheckbox', { name: 'MVP' }).click()
    await expect(tag).toHaveText('MVP')

    const n = Date.now() % 1_000_000
    const csv = `Summary,Issue key,Issue Type,Status\nFrom Jira,CDPP-${n},Epic,To Do`
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Import from Jira' }).click()
    const jira = page.getByRole('dialog', { name: 'Import from Jira' })
    await jira
      .getByLabel('Jira export')
      .setInputFiles({ name: 'Jira.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
    await jira.getByRole('button', { name: 'Import', exact: true }).click()
    await expect(jira.getByRole('status')).toContainText('1 new epic')
    await jira.getByRole('button', { name: 'Close' }).last().click()
    await expect(page.getByRole('row', { name: 'From Jira' })).toBeVisible()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(tag).toHaveText('—')

    // Made elsewhere, so only a fresh read of the roadmap has it.
    await send(request, 'post', '/epics', { title: 'After' }, board)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Tracker' }).click()
    const tracker = page.getByRole('dialog', { name: 'Tracker' })
    await tracker.getByRole('button', { name: 'Save' }).click()
    await expect(tracker).toBeHidden()
    await expect(page.getByRole('row', { name: 'After' })).toBeVisible()
  } finally {
    await removeBoard(request, board)
  }
})
