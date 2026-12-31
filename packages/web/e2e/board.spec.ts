import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { addBoard, removeBoard } from './own-board'

const created: string[] = []

// The board may lag behind writes (D54), so reload until the card is listed. Each round waits
// for the board request itself: on Jira it takes about a second, one search per column.
const reloadUntilVisible = async (page: Page, card: Locator): Promise<void> => {
  await expect(async () => {
    await Promise.all([page.waitForResponse('**/api/boards/*/board'), page.reload()])
    await expect(card).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
}

// A whole run leaves some thirty items on KAN, the dispatch one with its tasks: one at a time
// they took longer than the hook's 30 seconds, so they go a few at once, with time to spare.
test.afterAll(async () => {
  if (!test.info().project.name.startsWith('jira')) return
  test.setTimeout(120_000)
  const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN } = process.env
  const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')
  const left = [...created]
  const remove = async (): Promise<void> => {
    for (let ref = left.shift(); ref !== undefined; ref = left.shift())
      await fetch(`${JIRA_BASE_URL}/rest/api/3/issue/${ref}?deleteSubtasks=true`, {
        method: 'DELETE',
        headers: { Authorization: `Basic ${auth}` },
      })
  }
  await Promise.all([remove(), remove(), remove(), remove()])
})

// A test that times out has lost its own request context by the time its finally runs, and
// a pause left on would fail every test after it.
test.afterEach(async ({ request }) => {
  await request.post('/api/engine/resume')
})

test('a new item shows up in To Do and is still there after a reload', async ({
  page,
  request,
}) => {
  const title = `e2e ${Date.now()}`
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  await expect(toDo).toBeVisible()

  // New item sits on the column new items start in.
  await toDo.getByRole('button', { name: 'New item' }).click()
  const dialog = page.getByRole('dialog', { name: 'New item' })
  await dialog.getByLabel('Title').fill(title)
  // The same editor as in the item detail, so formatting is markdown from the start.
  const editor = dialog.getByRole('textbox', { name: 'Description' })
  // Anywhere in the box, not only its first line, puts the cursor in the editor.
  await editor.click({ position: { x: 20, y: 140 } })
  await expect(editor).toBeFocused()
  await page.keyboard.type('first line')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('second line ')
  await dialog.getByRole('button', { name: 'Bold' }).click()
  await expect(editor).toBeFocused()
  await page.keyboard.type('loud')
  // A click beside it or Escape keeps what was typed: only Cancel or the X throw it away.
  await page.mouse.click(5, 5)
  await page.keyboard.press('Escape')
  await expect(dialog.getByLabel('Title')).toHaveValue(title)
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(dialog).toBeHidden()

  const card = toDo.getByRole('article', { name: title })
  await expect(card).toBeVisible()
  // The card shows no body (D172); what was typed is checked where it is stored.
  await expect(card).not.toContainText('first line')
  const ref = (await card.getByText(/^[A-Z][A-Z0-9]*-\d+$/).textContent()) ?? ''
  expect(ref).not.toBe('')
  created.push(ref)
  const stored = (await (await request.get(`/api/boards/main/items/${ref}`)).json()) as {
    item: { body: string }
  }
  expect(stored.item.body).toBe('first line\nsecond line **loud**')

  await reloadUntilVisible(page, toDo.getByRole('article', { name: title }))
})

// On Jira a create takes seconds, long enough for a read of the board to come back first and
// list the new item already.
test('a new item read back before its create returns is on the board once', async ({ page }) => {
  const title = `e2e once ${Date.now()}`
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  await expect(toDo).toBeVisible()
  await page.route('**/api/boards/*/items', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    const res = await route.fetch()
    await page.waitForResponse(
      async (r) => r.url().endsWith('/board') && (await r.text()).includes(title),
      { timeout: 20_000 },
    )
    const { ref } = (await res.json()) as { ref: string }
    created.push(ref)
    await route.fulfill({ response: res })
  })

  await page.getByRole('button', { name: 'New item' }).click()
  const dialog = page.getByRole('dialog', { name: 'New item' })
  await dialog.getByLabel('Title').fill(title)
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(dialog).toBeHidden({ timeout: 25_000 })
  await expect(toDo.getByRole('article', { name: title })).toHaveCount(1)
})

const createThroughApi = async (request: APIRequestContext, title: string): Promise<string> => {
  const res = await request.post('/api/boards/main/items', { data: { title, body: '' } })
  expect(res.ok()).toBe(true)
  const { ref } = (await res.json()) as { ref: string }
  created.push(ref)
  return ref
}

// D172: a card's name tag wears the person's face from the tracker, the engine's own person's
// cards included, so theirs read apart from the unassigned ones; it shows its epic rather than
// a line of its body, and each column scrolls on its own while the page stays put. People, the
// assignee and the epic are stubbed onto the SQLite board, which has none of them. Cards of one
// epic share a colour that another epic does not (D176).
test("a card shows its person's face and its epic, and only its column scrolls", async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'stubs people onto a SQLite board')
  const title = `e2e face ${Date.now()}`
  const res = await request.post('/api/boards/main/items', {
    data: { title, body: 'a body the card leaves out' },
  })
  const { ref } = (await res.json()) as { ref: string }
  created.push(ref)
  const sibling = `e2e same epic ${Date.now()}`
  const other = `e2e other epic ${Date.now()}`
  const epics: Record<string, { ref: string; title: string }> = {
    [ref]: { ref: 'TSK-8', title: 'Billing' },
    [await createThroughApi(request, sibling)]: { ref: 'TSK-8', title: 'Billing' },
    [await createThroughApi(request, other)]: { ref: 'TSK-9', title: 'Onboarding' },
  }
  const face = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="teal"/></svg>')}`
  await page.route('**/api/boards/*/people', (route) =>
    route.fulfill({ json: [{ id: 'acc-1', name: 'Eli Ye', avatar: face }] }),
  )
  await page.route('**/api/boards/*/epics', (route) =>
    route.fulfill({
      json: {
        epics: [
          { ref: 'TSK-8', title: 'Billing' },
          { ref: 'TSK-9', title: 'Onboarding' },
        ],
        tags: [],
        categories: [],
        makes: false,
      },
    }),
  )
  await page.route('**/api/boards/*/board', async (route) => {
    const res = await route.fetch()
    const board = (await res.json()) as {
      assignee?: string
      columns: { items: { ref: string }[] }[]
    }
    board.assignee = 'acc-1'
    for (const item of board.columns.flatMap((c) => c.items)) {
      if (epics[item.ref]) Object.assign(item, { epic: epics[item.ref] })
      if (item.ref === ref) Object.assign(item, { assignee: 'acc-1', assigneeName: 'Eli Ye' })
    }
    await route.fulfill({ response: res, json: board })
  })
  await page.goto('/')
  const card = page.getByRole('article', { name: title })
  // Only the face is on the card, its name on hover; the face hands the card to someone else
  // without opening it (D183).
  const face0 = card.getByRole('button', { name: 'Assignee: Eli Ye' })
  await expect(face0.getByRole('img', { name: 'Eli Ye' })).toHaveAttribute('src', face)
  await expect(card.getByText('Eli Ye', { exact: true })).toHaveCount(0)
  const sent: unknown[] = []
  await page.route(`**/api/boards/*/items/${ref}/assignee`, async (route) => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: {} })
  })
  await face0.click()
  await page.getByPlaceholder('Search people').fill('unass')
  await page.getByRole('option', { name: 'Unassigned' }).click()
  await expect.poll(() => sent).toEqual([{ assignee: null }])
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.unroute(`**/api/boards/*/items/${ref}/assignee`)
  await expect(card.getByText('Billing')).toBeVisible()
  await expect(card.getByText('a body the card leaves out')).toHaveCount(0)
  // An epic is outlined in its colour (D216), so its text carries the colour.
  const colour = (title: string, epic: string) =>
    page
      .getByRole('article', { name: title })
      .getByText(epic)
      .evaluate((e) => getComputedStyle(e).color)
  const billing = await colour(title, 'Billing')
  expect(await colour(sibling, 'Billing')).toBe(billing)
  expect(await colour(other, 'Onboarding')).not.toBe(billing)
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight),
  ).toBe(true)
  await page.screenshot({ path: process.env['SOUZU_SHOT'] ?? 'test-results/board.png' })

  // What the tracker holds as its epic, changed below.
  let itsEpic = epics[ref]
  // The detail's assignee wears the same face, in its trigger and its list.
  await page.route(`**/api/boards/*/items/${ref}`, async (route) => {
    const res = await route.fetch()
    const detail = (await res.json()) as { item: { assignee?: string } }
    detail.item.assignee = 'acc-1'
    Object.assign(detail.item, { epic: itsEpic })
    await route.fulfill({ response: res, json: detail })
  })
  const moved: unknown[] = []
  await page.route(`**/api/boards/*/items/${ref}/epic`, async (route) => {
    moved.push(route.request().postDataJSON())
    const res = await page.request.get(`/api/boards/main/items/${ref}`)
    const { item } = (await res.json()) as { item: object }
    itsEpic = { ref: 'TSK-9', title: 'Onboarding' }
    await route.fulfill({ json: { ...item, epic: itsEpic } })
  })
  await card.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog')
  const assignee = dialog.getByRole('button', { name: 'Assignee' })
  await expect(assignee.getByRole('img', { name: 'Eli Ye' })).toHaveAttribute('src', face)
  await assignee.click()
  await page.getByPlaceholder('Search people').fill('eli')
  await expect(page.getByRole('option')).toHaveCount(1)
  await expect(
    page.getByRole('option', { name: 'Eli Ye' }).getByRole('img', { name: 'Eli Ye' }),
  ).toHaveAttribute('src', face)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toBeHidden()
  // Its epic, which a search finds another of to put it under (D184).
  const epic = dialog.getByRole('button', { name: 'Epic' })
  await expect(epic).toContainText('Billing')
  // In its card's colour, so the two read as one epic.
  expect(await epic.getByText('Billing').evaluate((e) => getComputedStyle(e).color)).toBe(billing)
  await epic.click()
  await page.getByPlaceholder('Search epics').fill('onb')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option', { name: /Onboarding/ }).click()
  await expect.poll(() => moved).toEqual([{ epic: 'TSK-9' }])
  await expect(epic).toContainText('Onboarding')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()

  // The people picker keeps one width whether anyone is picked, and finds a person by name.
  const picker = page.getByRole('button', { name: 'Everyone' })
  const before = (await picker.boundingBox())!.width
  await picker.click()
  const search = page.getByPlaceholder('Search people')
  await search.fill('zz')
  await expect(page.getByRole('option', { name: 'Eli Ye' })).toHaveCount(0)
  await search.fill('eli')
  await page.getByRole('option', { name: 'Eli Ye' }).click()
  await page.keyboard.press('Escape')
  const after = (await page
    .getByRole('banner')
    .getByRole('button', { name: /Eli Ye/ })
    .boundingBox())!.width
  expect(after).toBe(before)

  // Everyone picked goes at once: from the picker, and on a phone from its menu.
  const chosen = page.getByRole('banner').getByRole('button', { name: /Eli Ye/ })
  const saved = () => page.evaluate(() => localStorage.getItem('souzu-board-people'))
  await chosen.click()
  await page.getByRole('option', { name: 'Unassigned' }).click()
  await page.keyboard.press('Escape')
  await expect.poll(saved).toBe('["acc-1","_unassigned"]')
  await chosen.locator('[data-slot="trailingClear"]').click()
  await expect(picker).toBeVisible()
  await expect(page.getByRole('listbox')).toBeHidden()
  await expect.poll(saved).toBe('[]')
  await page.setViewportSize({ width: 360, height: 740 })
  await picker.click()
  await page.getByRole('option', { name: 'Eli Ye' }).click()
  await page.getByRole('option', { name: 'Unassigned' }).click()
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(page.getByRole('option', { selected: true })).toHaveCount(0)
  await expect.poll(saved).toBe('[]')
})

// The board's own reads, each by its query: whose cards it asked for.
function boardReads(page: Page): string[] {
  const reads: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (/\/api\/boards\/[^/]+\/board$/.test(url.pathname)) reads.push(url.search)
  })
  return reads
}

test('a saved pick shows only its cards from the first read, before the people are read (D144)', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'stubs people onto a SQLite board')
  let answer!: () => void
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route('**/api/boards/*/people', async (route) => {
    await held
    await route.fulfill({ json: [{ id: 'acc-1', name: 'Eli Ye' }] })
  })
  const reads = boardReads(page)
  await page.addInitScript(() => localStorage.setItem('souzu-board-people', '["acc-1"]'))
  await page.goto('/')
  await expect.poll(() => reads.length).toBeGreaterThan(0)
  expect(reads[0]).toBe('?person=acc-1')
  answer()
  await expect(page.getByRole('banner').getByRole('button', { name: /Eli Ye/ })).toBeVisible()
  expect(reads.every((q) => q === '?person=acc-1')).toBe(true)
})

test('a saved pick no longer on the tracker is dropped once the people are read', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'stubs people onto a SQLite board')
  await page.route('**/api/boards/*/people', (route) =>
    route.fulfill({ json: [{ id: 'acc-1', name: 'Eli Ye' }] }),
  )
  const reads = boardReads(page)
  await page.addInitScript(() => localStorage.setItem('souzu-board-people', '["gone"]'))
  await page.goto('/')
  await expect.poll(() => reads.includes('')).toBe(true)
})

test('dragging an item to another column moves it, and it stays there', async ({
  page,
  request,
}) => {
  const title = `e2e drag ${Date.now()}`
  await createThroughApi(request, title)
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  // Someone picks it up: no rule watches Refining, so the engine leaves it there (D113).
  const refining = page.getByRole('region', { name: /^Refining/ })
  await reloadUntilVisible(page, toDo.getByRole('article', { name: title }))

  await toDo.getByRole('article', { name: title }).dragTo(refining)
  await expect(refining.getByRole('article', { name: title })).toBeVisible()
  await expect(toDo.getByRole('article', { name: title })).toHaveCount(0)

  await reloadUntilVisible(page, refining.getByRole('article', { name: title }))
})

test('a card moved to a column goes to its bottom, and a drag inside one reorders it (D115)', async ({
  page,
  request,
}) => {
  const stamp = Date.now()
  const x = `e2e rank x ${stamp}`
  const y = `e2e rank y ${stamp}`
  const z = `e2e rank z ${stamp}`
  const refs: Record<string, string> = {}
  for (const title of [x, y, z]) refs[title] = await createThroughApi(request, title)
  // Created x, y, z: moved y, then x, then z, they line up in the order they arrived.
  for (const title of [y, x, z]) {
    const res = await request.post(`/api/boards/main/items/${refs[title]}/transition`, {
      data: { from: 'to-do', to: 'refining' },
    })
    expect(res.ok()).toBe(true)
  }
  await page.goto('/')
  const refining = page.getByRole('region', { name: /^Refining/ })
  const order = async (): Promise<string[]> =>
    (
      await refining
        .getByRole('article')
        .evaluateAll((cards) => cards.map((c) => c.getAttribute('aria-label') ?? ''))
    ).filter((t) => [x, y, z].includes(t))
  await expect(async () => {
    await Promise.all([page.waitForResponse('**/api/boards/*/board'), page.reload()])
    expect(await order()).toEqual([y, x, z])
  }).toPass({ timeout: 20_000 })

  // The gap between y and x shows one line in one place, whichever of the two is pointed at.
  const card = async (name: string) =>
    (await refining.getByRole('article', { name }).boundingBox())!
  const [above, below, held] = [await card(y), await card(x), await card(z)]
  const line = refining.locator('article > span[aria-hidden]')
  const middle = async (): Promise<number> => {
    await expect(line).toHaveCount(1)
    const box = (await line.boundingBox())!
    return box.y + box.height / 2
  }
  const gap = (above.y + above.height + below.y) / 2
  await page.mouse.move(held.x + 40, held.y + 20)
  await page.mouse.down()
  await page.mouse.move(above.x + 40, above.y + above.height - 8, { steps: 5 })
  await expect.poll(middle).toBeCloseTo(gap, 0)
  await page.mouse.move(below.x + 40, below.y + 8, { steps: 5 })
  await expect.poll(middle).toBeCloseTo(gap, 0)
  // Let go where it was picked up: nothing moves.
  await page.mouse.move(held.x + 40, held.y + 20, { steps: 5 })
  await expect(line).toHaveCount(0)
  await page.mouse.up()
  expect(await order()).toEqual([y, x, z])

  // z dropped on the top half of y goes just before it.
  await refining
    .getByRole('article', { name: z })
    .dragTo(refining.getByRole('article', { name: y }), { targetPosition: { x: 40, y: 8 } })
  await expect.poll(order).toEqual([z, y, x])
  await expect(async () => {
    await Promise.all([page.waitForResponse('**/api/boards/*/board'), page.reload()])
    expect(await order()).toEqual([z, y, x])
  }).toPass({ timeout: 20_000 })
})

test('a code block in a body copies with one click', async ({ page, request, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const title = `e2e copy ${Date.now()}`
  const res = await request.post('/api/boards/main/items', {
    data: { title, body: 'Run this:\n\n```sh\npnpm dev --filter web\n```' },
  })
  const { ref } = (await res.json()) as { ref: string }
  created.push(ref)
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  await reloadUntilVisible(page, toDo.getByRole('article', { name: title }))
  await toDo.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('.code-block').hover()
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Copied', exact: true })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('pnpm dev --filter web\n')
})

test('two stations on one tracker status keep the item apart, and the tracker still wins', async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name === 'jira-direct', 'every station has a status of its own there')
  const title = `e2e shared ${Date.now()}`
  const ref = await createThroughApi(request, title)
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  const splitDone = page.getByRole('region', { name: /^Split Done/ })
  await reloadUntilVisible(page, toDo.getByRole('article', { name: title }))

  // Split Done is the last column, past the edge of the window, so not a drag.
  await toDo.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Move to' }).click()
  await page.getByRole('menuitem', { name: 'Split Done', exact: true }).click()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(splitDone.getByRole('article', { name: title })).toBeVisible()
  await reloadUntilVisible(page, splitDone.getByRole('article', { name: title }))
  await expect(toDo.getByRole('article', { name: title })).toHaveCount(0)
  if (info.project.name !== 'jira') {
    // The Workflow page of a local board keeps no shared status, so settings.spec, running beside
    // this one, cannot save while a card is left here.
    const back = await request.post(`/api/boards/main/items/${ref}/transition`, {
      data: { from: 'split-done', to: 'to-do' },
    })
    expect(back.ok(), await back.text()).toBe(true)
    return
  }

  // Jira only holds the shared status; moving the card there takes it off both stations.
  const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN } = process.env
  const keys: Record<string, string> = JSON.parse(String(process.env['JIRA_TEST_ITEM_STATUSES']))
  const headers = {
    Authorization: `Basic ${Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  }
  const issue = `${JIRA_BASE_URL}/rest/api/3/issue/${ref}`
  const status = (await (await fetch(`${issue}?fields=status`, { headers })).json()) as {
    fields: { status: { id: string } }
  }
  expect(status.fields.status.id).toBe(keys['refining'])
  const { transitions } = (await (await fetch(`${issue}/transitions`, { headers })).json()) as {
    transitions: { id: string; to: { id: string } }[]
  }
  const toDone = transitions.find((t) => t.to.id === keys['done'])
  expect(toDone).toBeDefined()
  const moved = await fetch(`${issue}/transitions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ transition: { id: toDone?.id } }),
  })
  expect(moved.ok).toBe(true)
  const done = page.getByRole('region', { name: /^Done/ })
  await reloadUntilVisible(page, done.getByRole('article', { name: title }))
  await expect(splitDone.getByRole('article', { name: title })).toHaveCount(0)
})

test('moving an item someone else already moved says where it went', async ({ page, request }) => {
  const title = `e2e conflict ${Date.now()}`
  const ref = await createThroughApi(request, title)
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  await reloadUntilVisible(page, toDo.getByRole('article', { name: title }))

  // Someone else moves it while this page still shows it in To Do.
  const behind = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'needs-answers' },
  })
  expect(behind.ok()).toBe(true)

  // Moving without dragging is in the item's More menu.
  await toDo.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Move to' }).click()
  await page.getByRole('menuitem', { name: 'Done', exact: true }).click()

  // exact: the toast also renders a hidden copy for screen readers, prefixed "Notification".
  await expect(
    page.getByText(`${ref} was just moved by someone else`, { exact: true }),
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole('region', { name: /^Needs Answers/ }).getByRole('article', { name: title }),
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: /^Done/ }).getByRole('article', { name: title }),
  ).toHaveCount(0)
})

test('a status added in the config is a column, marked by who handles it, with its own buttons', async ({
  page,
  request,
}) => {
  const title = `e2e triage ${Date.now()}`
  const ref = await createThroughApi(request, title)
  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'triage' },
  })
  expect(moved.ok()).toBe(true)
  await page.goto('/')
  const triage = page.getByRole('region', { name: /^Triage/ })
  await reloadUntilVisible(page, triage.getByRole('article', { name: title }))
  await expect(triage.getByRole('img', { name: 'Waiting for a person' })).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: /^Ready to Split/ })
      .getByRole('img', { name: 'An agent picks items up from here on its own' }),
  ).toBeVisible()
  await expect(page.getByRole('region', { name: /^To Do/ }).getByRole('img')).toHaveCount(0)

  await triage.getByRole('button', { name: title, exact: true }).click()
  const detail = page.getByRole('dialog')
  await detail.getByRole('button', { name: '→ Ready to Split' }).click()
  await expect(detail).toBeHidden()
  // The split rule picks it up from there.
  const stored = (await (await request.get(`/api/boards/main/items/${ref}`)).json()) as {
    item: { status: string }
  }
  expect(['ready-to-split', 'splitting', 'split-review']).toContain(stored.item.status)
})

test('a card moved behind an open dialog does not fly over it', async ({ page, request }) => {
  const open = `e2e under dialog ${Date.now()}`
  const behind = `${open} behind`
  await createThroughApi(request, open)
  const ref = await createThroughApi(request, behind)
  await page.addInitScript(() => {
    const flights: string[] = []
    Object.assign(window, { flights })
    const start = document.startViewTransition?.bind(document)
    if (start === undefined) return
    document.startViewTransition = (update) => {
      flights.push('started')
      return start(update)
    }
  })
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  await reloadUntilVisible(page, toDo.getByRole('article', { name: behind }))
  await toDo.getByRole('button', { name: open, exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()

  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'triage' },
  })
  expect(moved.ok()).toBe(true)
  // The board behind the dialog takes the move on its next read, without a flight.
  await expect(
    page.locator('section[aria-labelledby="column-triage"]').getByLabel(behind, { exact: true }),
  ).toBeAttached({ timeout: 20_000 })
  const flights = await page.evaluate(() => (window as unknown as { flights: string[] }).flights)
  expect(flights).toEqual([])
})

test('an AI review station sends the item where the outcome the agent picked goes', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  const approved = `e2e ai review ${Date.now()}`
  // The fake runner reports the rule's first outcome unless the title names another.
  const changes = `${approved} [fake:changes]`
  const refs = [await createThroughApi(request, approved), await createThroughApi(request, changes)]
  for (const ref of refs) {
    const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
      data: { from: 'to-do', to: 'ai-review' },
    })
    expect(moved.ok()).toBe(true)
  }

  await page.goto('/')
  await expect(
    page
      .getByRole('region', { name: /^AI Review/ })
      .getByRole('img', { name: 'An agent picks items up from here on its own' }),
  ).toBeVisible()
  const inReview = page.getByRole('region', { name: /^In Review/ })
  await expect(inReview.getByRole('article', { name: approved, exact: true })).toBeVisible({
    timeout: 90_000,
  })
  await inReview.getByRole('button', { name: approved, exact: true }).click()
  const dialog = page.getByRole('dialog')
  const run = dialog.getByRole('listitem', { name: 'Run ai-review attempt 1' })
  // The engine moves the item before it ends the Run, and on Jira the move returns only after
  // reading the issue back, so the card can stand in its new column for seconds first.
  await expect(run).toContainText('succeeded', { timeout: 30_000 })
  await expect(run).toContainText(/AI Review\s*→\s*to\s*In Review/)
  await expect(dialog.getByRole('article', { name: 'Comment by Agent' })).toContainText(
    'The fake runner reviewed this and says succeeded.',
  )

  // The other one went the other way. Rule execute picks it up from there and sends it on,
  // so the Run is what says where it went.
  await expect(async () => {
    const detail = (await (await request.get(`/api/boards/main/items/${refs[1]}`)).json()) as {
      runs: { rule: string; outcome?: string; from?: string; to?: string }[]
    }
    expect(detail.runs.find((r) => r.rule === 'ai-review')).toMatchObject({
      outcome: 'changes',
      from: 'ai-review',
      to: 'in-progress',
    })
  }).toPass({ timeout: 90_000 })
})

test('open an item, edit it in markdown with an image, comment, and find it all after a reload', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000)
  const title = `e2e detail ${Date.now()}`
  await createThroughApi(request, title)
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  await reloadUntilVisible(page, toDo.getByRole('article', { name: title }))

  // Anywhere on the card opens it, not only the title.
  await toDo.getByRole('article', { name: title }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: title })).toBeVisible()

  await dialog.getByLabel('Attach a file').setInputFiles({
    name: 'dot.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
      'base64',
    ),
  })
  await expect(
    dialog.getByRole('region', { name: 'Attachments' }).getByRole('link', { name: 'dot.png' }),
  ).toBeVisible()

  await dialog.getByRole('button', { name: 'Edit' }).click()
  const editor = dialog.getByRole('textbox', { name: 'Description' })
  // A toolbar button hands focus back to the editor a frame later; wait before typing on.
  const bold = async (): Promise<void> => {
    // The body's toolbar, above the comment box's own.
    await dialog.getByRole('button', { name: 'Bold' }).first().click()
    await expect(editor).toBeFocused()
  }
  await editor.click()
  await page.keyboard.type('Needs ')
  await bold()
  await page.keyboard.type('care')
  await bold()
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('second line')
  await page.keyboard.press('Enter')
  await dialog.getByRole('button', { name: 'Insert dot.png' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()

  const image = dialog.locator('.markdown img')
  // On Jira a save is several round trips (re-read, image media id, write, read back).
  await expect(dialog.getByRole('button', { name: 'Edit' })).toBeVisible({ timeout: 20_000 })
  await expect(dialog.locator('.markdown strong')).toHaveText('care')
  await expect(dialog.locator('.markdown br:not(.ProseMirror-trailingBreak)')).toHaveCount(1)
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1)

  // Typed is what shows: a line starting with > stays text, not a quote.
  await dialog.getByLabel('Add a comment').fill('>=22.12 is fine')
  await dialog.getByRole('button', { name: 'Comment', exact: true }).click()
  // The author is "You" on sqlite and the Jira account's name on Jira.
  await expect(dialog.getByRole('article', { name: /^Comment by / })).toContainText(
    '>=22.12 is fine',
  )
  // The thread folds away and back; adding a comment stays at hand either way.
  await dialog.getByRole('button', { name: '1 comment · Hide' }).click()
  await expect(dialog.getByRole('article', { name: /^Comment by / })).toBeHidden()
  await expect(dialog.getByLabel('Add a comment')).toBeVisible()
  await dialog.getByRole('button', { name: '1 comment · Show' }).click()
  await expect(dialog.getByRole('article', { name: /^Comment by / })).toBeVisible()

  await page.reload()
  await reloadUntilVisible(page, toDo.getByRole('article', { name: title }))
  await toDo.getByRole('button', { name: title, exact: true }).click()
  await expect(dialog.locator('.markdown strong')).toHaveText('care')
  await expect(dialog.locator('.markdown img')).toBeVisible()
  await expect(dialog.getByRole('article', { name: /^Comment by / })).toContainText(
    '>=22.12 is fine',
  )
  // One's own note can be taken back, after a second click.
  await dialog.getByRole('button', { name: 'Delete comment' }).click()
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(dialog.getByText('No comments yet.')).toBeVisible()

  // An image the body still shows is not deleted; a file nothing shows is, after asking.
  await dialog.getByRole('button', { name: 'Delete dot.png', exact: true }).click()
  await dialog.getByRole('button', { name: 'Delete dot.png for good' }).click()
  await expect(dialog.getByText(/body still shows dot\.png/)).toBeVisible({ timeout: 20_000 })
  await expect(
    dialog.getByRole('region', { name: 'Attachments' }).getByRole('link', { name: 'dot.png' }),
  ).toBeVisible()
  await dialog.getByLabel('Attach a file').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('notes'),
  })
  await expect(dialog.getByRole('link', { name: 'notes.txt' })).toBeVisible({ timeout: 20_000 })
  await dialog.getByRole('button', { name: 'Delete notes.txt', exact: true }).click()
  await dialog.getByRole('button', { name: 'Delete notes.txt for good' }).click()
  await expect(dialog.getByRole('link', { name: 'notes.txt' })).toHaveCount(0, { timeout: 20_000 })
  await expect(
    dialog
      .getByRole('listitem', { name: /^Activity by / })
      .filter({ hasText: 'Deleted attachment notes.txt.' }),
  ).toBeVisible()
})

test('an item dragged to Ready to Split is split, approved, executed, and accepted', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  const title = `e2e split ${Date.now()}`
  await createThroughApi(request, title)
  // How each card flight went: two cards of one name abort it, without an error on the page.
  await page.addInitScript(() => {
    const flights: string[] = []
    Object.assign(window, { flights })
    const start = document.startViewTransition?.bind(document)
    if (start === undefined) return
    document.startViewTransition = (update) => {
      const t = start(update)
      t.ready.then(
        () => flights.push('played'),
        () => flights.push('aborted'),
      )
      return t
    }
  })
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  await reloadUntilVisible(page, toDo.getByRole('article', { name: title }))

  await toDo
    .getByRole('article', { name: title })
    .dragTo(page.getByRole('region', { name: /^Ready to Split/ }))

  // The board reads itself again on its own; nobody reloads from here on.
  const splitting = page.getByRole('region', { name: /^Splitting/ })
  const card = splitting.getByRole('article', { name: title })
  await expect(card).toBeVisible({ timeout: 60_000 })
  await expect(card.getByText('Running')).toBeVisible()

  const review = page.getByRole('region', { name: /^Split Review/ })
  await expect(review.getByRole('article', { name: title })).toBeVisible({ timeout: 60_000 })
  await expect(review.getByRole('article', { name: title }).getByText('Running')).toHaveCount(0)
  // The engine's moves flew the card across, none aborted (the drop itself does not fly).
  const flights = await page.evaluate(() => (window as unknown as { flights: string[] }).flights)
  expect(flights).toContain('played')
  expect(flights).not.toContain('aborted')

  await review.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog')
  const run = dialog.getByRole('listitem', { name: 'Run split attempt 1' })
  // Ended after the move, as above.
  await expect(run).toContainText('succeeded', { timeout: 30_000 })
  // Where it was claimed from and where the engine moved it.
  await expect(run).toContainText(/Ready to Split\s*→\s*to\s*Split Review/)
  // The engine's comment on it says the same, so it is not shown again among the comments.
  await expect(dialog.getByRole('article', { name: 'Comment by Engine' })).toHaveCount(0)
  // The agent finished rather than asked, so there is nothing to answer.
  await expect(dialog.getByLabel('Add a comment')).toBeVisible()
  await expect(dialog.getByRole('button', { name: /^Answer and send to/ })).toHaveCount(0)

  // The fake runner made two tasks, the second waiting for the first.
  await expect(dialog.getByRole('listitem', { name: /^Task / })).toHaveCount(2)
  await expect(dialog.getByRole('listitem', { name: 'Task Prepare' })).toContainText('To Do')
  await expect(dialog.getByRole('listitem', { name: 'Task Build' })).toContainText(
    /Waits for [A-Z]+-\d+ Prepare/,
  )
  await dialog.getByRole('button', { name: '→ In Progress' }).click()
  await expect(dialog).toBeHidden()

  // Rule execute picks it up where it is and walks both tasks to done.
  const inProgress = page.getByRole('region', { name: /^In Progress/ })
  await expect(inProgress.getByRole('article', { name: title }).getByText('Running')).toBeVisible({
    timeout: 60_000,
  })
  const inReview = page.getByRole('region', { name: /^In Review/ })
  await expect(inReview.getByRole('article', { name: title })).toContainText('2/2 tasks', {
    timeout: 60_000,
  })
  // Gone from where it ran at once: the running ring's endless animation once held the
  // leaving card there for its full 3 seconds.
  await expect(inProgress.getByRole('article', { name: title })).toHaveCount(0, { timeout: 500 })

  await inReview.getByRole('button', { name: title, exact: true }).click()
  await expect(dialog.getByRole('listitem', { name: 'Run execute attempt 1' })).toContainText(
    'succeeded',
    { timeout: 30_000 },
  )
  await expect(dialog.getByRole('listitem', { name: 'Task Build' })).toContainText('Done')
  // Each move the agent made left its reason on the task (D67).
  await dialog.getByRole('listitem', { name: 'Task Build' }).getByRole('button').click()
  const task = page.getByRole('dialog').last()
  // What the agent did to it is on the task's own timeline, newest first.
  await expect(task.getByRole('listitem', { name: 'Activity by Engine' })).toHaveCount(3)
  await expect(task.getByRole('listitem', { name: 'Activity by Engine' }).first()).toContainText(
    /The agent moved it\s*In Review\s*→\s*to\s*Done/,
  )
  await task.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await dialog.getByRole('button', { name: '→ Done' }).click()
  await expect(dialog).toBeHidden()
  await reloadUntilVisible(
    page,
    page.getByRole('region', { name: /^Done/ }).getByRole('article', { name: title }),
  )
})

test('tasks are fixed by hand in split review, and a task done by hand counts', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  const title = `e2e fix tasks ${Date.now()}`
  const ref = await createThroughApi(request, title)
  const move = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'ready-to-split' },
  })
  expect(move.ok()).toBe(true)
  await page.goto('/')
  const review = page.getByRole('region', { name: /^Split Review/ })
  await expect(review.getByRole('article', { name: title })).toBeVisible({ timeout: 60_000 })
  await expect(review.getByRole('article', { name: title }).getByText('Running')).toHaveCount(0)

  await review.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog').first()
  const task = page.getByRole('dialog').last()
  await expect(dialog.getByRole('listitem', { name: /^Task / })).toHaveCount(2)

  // Drop the first task: the second one no longer waits for it.
  await dialog.getByRole('listitem', { name: 'Task Prepare' }).getByRole('button').click()
  await task.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete task' }).click()
  await task.getByRole('button', { name: 'Delete for good' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(dialog.getByRole('listitem', { name: /^Task / })).toHaveCount(1)
  await expect(dialog.getByRole('listitem', { name: 'Task Build' })).not.toContainText('Waits for')

  // Rename the other, then do it by hand.
  await dialog.getByRole('listitem', { name: 'Task Build' }).getByRole('button').click()
  await task.getByRole('button', { name: 'Edit' }).click()
  await task.getByLabel('Title').fill('Build by hand')
  await task.getByRole('button', { name: 'Save' }).click()
  await expect(task.getByRole('heading', { name: 'Build by hand' })).toBeVisible()
  await task.getByRole('button', { name: 'Take over' }).click()
  await expect(task.getByRole('button', { name: 'Hand back' })).toBeVisible()
  await task.getByLabel('Add a comment').fill('Doing this one myself.')
  await task.getByRole('button', { name: 'Comment', exact: true }).click()
  // Taking it over left its own line too (D74).
  await expect(
    task
      .getByRole('article', { name: /^Comment by / })
      .filter({ hasText: 'Doing this one myself.' }),
  ).toBeVisible()
  await expect(
    task
      .getByRole('listitem', { name: /^Activity by / })
      .filter({ hasText: /Moved\s*To Do\s*→\s*to\s*Manual/ }),
  ).toBeVisible()
  await task.getByRole('button', { name: 'Mark done' }).click()
  await expect(task.getByRole('button', { name: 'Hand back' })).toHaveCount(0)
  await task.getByRole('button', { name: 'Close' }).click()
  await expect(dialog.getByRole('listitem', { name: 'Task Build by hand' })).toContainText('Done')

  // Nothing is left for the agent, so execute succeeds at once.
  await dialog.getByRole('button', { name: '→ In Progress' }).click()
  await expect(dialog).toBeHidden()
  const inReview = page.getByRole('region', { name: /^In Review/ })
  await expect(inReview.getByRole('article', { name: title })).toContainText('1/1 tasks', {
    timeout: 60_000,
  })
})

test('a blocked item carries on once its manual task is done, and finished work sent back with a note gets a task for it', async ({
  page,
  request,
}) => {
  test.setTimeout(300_000)
  const title = `e2e rework ${Date.now()} [fake:manual]`
  const ref = await createThroughApi(request, title)
  const move = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'ready-to-split' },
  })
  expect(move.ok()).toBe(true)
  await page.goto('/')
  const card = (column: RegExp) =>
    page.getByRole('region', { name: column }).getByRole('article', { name: title })
  const open = async (column: RegExp) => {
    await expect(card(column)).toBeVisible({ timeout: 90_000 })
    await expect(card(column).getByText('Running')).toHaveCount(0, { timeout: 30_000 })
    await page
      .getByRole('region', { name: column })
      .getByRole('button', { name: title, exact: true })
      .click()
  }
  const dialog = page.getByRole('dialog').first()
  const task = page.getByRole('dialog').last()

  await open(/^Split Review/)
  await dialog.getByRole('button', { name: '→ In Progress' }).click()
  await expect(dialog).toBeHidden()

  // Execute does Prepare and stops at the manual Build.
  await open(/^Blocked/)
  await dialog.getByRole('listitem', { name: 'Task Build' }).getByRole('button').click()
  await task.getByRole('button', { name: 'Mark done' }).click()
  await expect(task.getByRole('button', { name: 'Mark done' })).toHaveCount(0)
  await task.getByRole('button', { name: 'Close' }).click()
  await dialog.getByRole('button', { name: 'Close' }).click()

  // Nothing manual is left, so the engine picks it up again and finishes.
  await open(/^In Review/)
  await expect(
    dialog.getByRole('listitem', { name: 'Activity by Engine' }).filter({
      hasText: /Moved\s*Blocked\s*→\s*to\s*In Progress\s*no task is manual any more\./,
    }),
  ).toBeVisible()
  await dialog.getByLabel('Add a comment').fill('Build is missing the error page.')
  await dialog.getByRole('button', { name: 'Comment', exact: true }).click()
  await expect(
    dialog.getByRole('article').getByText('Build is missing the error page.'),
  ).toBeVisible()
  await dialog.getByRole('button', { name: '→ In Progress' }).click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })

  // Execute makes a new task from the note and does it; the done ones stay done (D123).
  await open(/^In Review/)
  await dialog.getByRole('listitem', { name: 'Task Rework' }).getByRole('button').click()
  await expect(task).toContainText('Build is missing the error page.')
  await task.getByRole('button', { name: 'Close' }).click()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(card(/^In Review/)).toContainText('3/3 tasks')
})

test('a dispatch rule runs each task on its own, and Stop on a task ends only that one', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  const title = `e2e dispatch ${Date.now()}`
  const ref = await createThroughApi(request, title)
  const split = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'ready-to-split' },
  })
  expect(split.ok()).toBe(true)
  await page.goto('/')
  const card = (column: RegExp) =>
    page.getByRole('region', { name: column }).getByRole('article', { name: title })
  await expect(card(/^Split Review/)).toBeVisible({ timeout: 60_000 })
  await expect(card(/^Split Review/).getByText('Running')).toHaveCount(0, { timeout: 30_000 })

  // The fake worker hangs on the task whose title says so.
  await page
    .getByRole('region', { name: /^Split Review/ })
    .getByRole('button', { name: title, exact: true })
    .click()
  const dialog = page.getByRole('dialog').first()
  const task = page.getByRole('dialog').last()
  await dialog.getByRole('listitem', { name: 'Task Prepare' }).getByRole('button').click()
  await task.getByRole('button', { name: 'Edit' }).click()
  await task.getByLabel('Title').fill('Prepare [fake:hang]')
  await task.getByRole('button', { name: 'Save' }).click()
  await expect(task.getByRole('heading', { name: 'Prepare [fake:hang]' })).toBeVisible()
  await task.getByRole('button', { name: 'Close' }).click()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()

  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'split-review', to: 'parallel' },
  })
  expect(moved.ok()).toBe(true)
  await expect(card(/^Parallel/).getByText('Running')).toBeVisible({ timeout: 60_000 })
  await page
    .getByRole('region', { name: /^Parallel/ })
    .getByRole('button', { name: title, exact: true })
    .click()
  await expect(dialog.getByRole('listitem', { name: /^Run dispatch attempt 1/ })).toContainText(
    'Prepare [fake:hang]',
  )
  await dialog
    .getByRole('listitem', { name: 'Task Prepare [fake:hang]' })
    .getByRole('button')
    .click()
  await task.getByRole('button', { name: 'Stop' }).click()
  // Stopped, the person has it: manual, and nothing put the item on hold.
  await expect(task.getByRole('button', { name: 'Hand back' })).toBeVisible()
  await expect(
    task.getByRole('listitem', { name: /^Activity by / }).filter({
      hasText: /Moved\s*In Progress\s*→\s*to\s*Manual\s*stopped the agent and took it over\./,
    }),
  ).toBeVisible()
  await task.getByRole('button', { name: 'Mark done' }).click()
  await expect(task.getByRole('button', { name: 'Hand back' })).toHaveCount(0)
  await task.getByRole('button', { name: 'Close' }).click()
  await expect(dialog.getByText('On hold', { exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()

  // Build waited for Prepare; its own agent does it, then the engine sends the item on.
  await expect(card(/^In Review/)).toContainText('2/2 tasks', { timeout: 90_000 })
})

test('Stop ends a running agent and holds the item; released, it starts over', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  const title = `e2e stop ${Date.now()} [fake:hang]`
  const ref = await createThroughApi(request, title)
  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'ready-to-split' },
  })
  expect(moved.ok()).toBe(true)
  await page.goto('/')
  const splitting = page.getByRole('region', { name: /^Splitting/ })
  const card = splitting.getByRole('article', { name: title })
  await expect(card.getByText('Running')).toBeVisible({ timeout: 60_000 })

  await splitting.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Stop' }).click()
  await expect(dialog.getByText('On hold', { exact: true })).toBeVisible()
  // The detail follows the Run until the engine has ended it.
  await expect(dialog.getByRole('listitem', { name: 'Run split attempt 1' })).toContainText(
    'cancelled',
    { timeout: 30_000 },
  )
  await dialog.getByRole('button', { name: 'Close' }).click()
  // While a dialog is open the board is hidden from the accessibility tree, and any check on
  // a card would pass on finding no card at all.
  await expect(dialog).toBeHidden()

  // Nothing moved: the card stays in Splitting, on hold, with no agent on it.
  await expect(card.getByText('Running')).toHaveCount(0, { timeout: 30_000 })
  await expect(card.getByText('On hold', { exact: true })).toBeVisible()
  await splitting.getByRole('button', { name: title, exact: true }).click()

  await dialog.getByRole('button', { name: 'Release' }).click()
  await expect(dialog.getByRole('button', { name: 'Hold' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
  // Back to Ready to Split and claimed again: a fresh Run hangs like the first.
  await expect(card.getByText('On hold', { exact: true })).toHaveCount(0, { timeout: 30_000 })
  await expect(card.getByText('Running')).toBeVisible({ timeout: 60_000 })

  // Leaves no hanging agent behind for the tests after this one.
  expect((await request.post(`/api/boards/main/items/${ref}/stop`)).ok()).toBe(true)
})

// Last: the pause holds back every test on this engine.
test('a paused engine starts nothing; resumed, it picks the waiting item up', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  await page.goto('/')
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.getByRole('menuitem', { name: 'Pause', exact: true }).click()
  await expect(page.getByText('The engine is paused')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible()

  const title = `e2e pause ${Date.now()}`
  const ref = await createThroughApi(request, title)
  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'ready-to-split' },
  })
  expect(moved.ok()).toBe(true)
  const waiting = page
    .getByRole('region', { name: /^Ready to Split/ })
    .getByRole('article', { name: title })
  await reloadUntilVisible(page, waiting)
  await expect(page.getByText('The engine is paused')).toBeVisible()
  // Several rounds of the 2-second poll go by without a Run.
  await page.waitForTimeout(8_000)
  await expect(waiting).toBeVisible()
  await expect(waiting.getByText('Running')).toHaveCount(0)

  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(page.getByText('The engine is paused')).toHaveCount(0)
  await expect(
    page.getByRole('region', { name: /^Split Review/ }).getByRole('article', { name: title }),
  ).toBeVisible({ timeout: 90_000 })
})

test('an item a failed Run moved is marked until a person moves it on', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  const title = `e2e fails [fake:failed] ${Date.now()}`
  const ref = await createThroughApi(request, title)
  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'ready-to-split' },
  })
  expect(moved.ok()).toBe(true)
  await page.goto('/')
  const card = page.getByRole('region', { name: /^Blocked/ }).getByRole('article', { name: title })
  await expect(card).toBeVisible({ timeout: 90_000 })
  await expect(card.getByText('Failed', { exact: true })).toBeVisible()

  // Moved on from the board, the mark goes with the move, not a refresh later.
  await page
    .getByRole('region', { name: /^Blocked/ })
    .getByRole('button', { name: title, exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Move to' }).click()
  await page.getByRole('menuitem', { name: 'Refining', exact: true }).click()
  await dialog.getByRole('button', { name: 'Close' }).click()
  const again = page
    .getByRole('region', { name: /^Refining/ })
    .getByRole('article', { name: title })
  await expect(again).toBeVisible()
  await expect(again.getByText('Failed', { exact: true })).toHaveCount(0, { timeout: 1_000 })
  await reloadUntilVisible(page, again)
  await expect(again).not.toHaveClass(/agent-failed/)
})

test('an agent that asked carries on once a person answers on the item (D122)', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  const title = `e2e asks [fake:needs_input] ${Date.now()}`
  const ref = await createThroughApi(request, title)
  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'ready-to-split' },
  })
  expect(moved.ok()).toBe(true)
  await page.goto('/')
  const asking = page.getByRole('region', { name: /^Needs Answers/ })
  await expect(asking.getByRole('article', { name: title })).toBeVisible({ timeout: 90_000 })

  await asking.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Answer the agent').fill('Use the blue one.')
  await dialog.getByRole('button', { name: 'Answer and send to Ready to Split' }).click()
  await expect(dialog).toBeHidden()

  // The fake asks again every time, so it comes back with a second Run behind it.
  await expect(asking.getByRole('article', { name: title })).toBeVisible({ timeout: 90_000 })
  await asking.getByRole('button', { name: title, exact: true }).click()
  await expect(dialog.getByRole('listitem', { name: /^Run split attempt/ })).toHaveCount(2)
  // The author is "You" on sqlite and the Jira account's name on Jira.
  await expect(
    dialog.getByRole('article', { name: /^Comment by / }).filter({ hasText: 'Use the blue one.' }),
  ).toBeVisible()
  await expect(
    dialog
      .getByRole('listitem', { name: /^Activity by / })
      .filter({ hasText: /Moved\s*Needs Answers\s*→\s*to\s*Ready to Split/ }),
  ).toBeVisible()
})

// W8 (D107): a call outside what the agent may do waits on the board. Approved, the agent
// carries on from where it was; denied, it asks on the item and the Run lists the refusal.
test('a call the agent asks about lights the card, and Approve or Deny on the item answers it', async ({
  page,
  request,
}) => {
  test.setTimeout(150_000)
  const approved = `e2e approve ${Date.now()} [fake:ask]`
  const denied = `e2e deny ${Date.now()} [fake:ask]`
  for (const title of [approved, denied]) {
    const ref = await createThroughApi(request, title)
    const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
      data: { from: 'to-do', to: 'ready-to-split' },
    })
    expect(moved.ok()).toBe(true)
  }
  await page.goto('/')
  const splitting = page.getByRole('region', { name: /^Splitting/ })
  for (const title of [approved, denied])
    await expect(
      splitting.getByRole('article', { name: title }).getByText('Waiting for you'),
    ).toBeVisible({ timeout: 60_000 })

  await splitting.getByRole('button', { name: approved, exact: true }).click()
  const dialog = page.getByRole('dialog')
  const asked = dialog.getByRole('region', { name: 'Waiting for you' })
  await expect(asked).toContainText('git push')
  await asked.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText('Allowed once: the agent carries on', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).first().click()
  await expect(
    page.getByRole('region', { name: /^Split Review/ }).getByRole('article', { name: approved }),
  ).toBeVisible({ timeout: 60_000 })

  await splitting.getByRole('button', { name: denied, exact: true }).click()
  await dialog
    .getByRole('region', { name: 'Waiting for you' })
    .getByRole('button', { name: 'Deny' })
    .click()
  await expect(
    page.getByText('Denied: the agent asks on the item instead', { exact: true }),
  ).toBeVisible()
  await expect(dialog.getByRole('listitem', { name: 'Run split attempt 1' })).toContainText(
    'needs_input',
    { timeout: 60_000 },
  )
  await expect(dialog.getByRole('list', { name: 'Refused to run split' })).toContainText(
    'Refused Bash: git push',
  )
})

test('clearing Done takes its cards off the board, and Show brings them back (D150)', async ({
  page,
  request,
}) => {
  const title = `e2e clear ${Date.now()}`
  const ref = await createThroughApi(request, title)
  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'done' },
  })
  expect(moved.ok()).toBe(true)
  await page.goto('/')
  const done = page.getByRole('region', { name: /^Done/ })
  await reloadUntilVisible(page, done.getByRole('article', { name: title }))
  try {
    await done.getByRole('button', { name: 'Clear Done' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Clear' }).click()
    await expect(done.getByRole('article', { name: title })).toHaveCount(0)
    await expect(done.getByText(/\d+ cleared/)).toBeVisible()
    // Cleared for everyone, so it stays off after a reload.
    await Promise.all([page.waitForResponse('**/api/boards/*/board'), page.reload()])
    await expect(done.getByRole('article', { name: title })).toHaveCount(0)

    await done.getByRole('button', { name: 'Show' }).click()
    await expect(done.getByRole('article', { name: title })).toBeVisible()
    await expect(done.getByText(/\d+ cleared/)).toHaveCount(0)
  } finally {
    await request.post('/api/boards/main/board/clear-done', { data: { show: true } })
  }
})

// D207: on a board whose tracker has no epics, souzu keeps them; one is added by typing its name.
test('a person adds an epic from the detail, and the card carries it', async ({
  page,
  request,
}) => {
  const title = `Epic home ${Date.now()}`
  const epic = `Payments ${Date.now()}`
  await createThroughApi(request, title)
  await page.goto('/')
  const card = page.getByRole('article', { name: title })
  await reloadUntilVisible(page, card)
  await card.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog')
  const picker = dialog.getByRole('button', { name: 'Epic' })
  await expect(picker).toContainText('No epic')
  await picker.click()
  await page.getByPlaceholder('Search or add an epic').fill(epic)
  await page.getByRole('option', { name: new RegExp(epic) }).click()
  await expect(picker).toContainText(epic)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(card.getByText(epic)).toBeVisible()

  // Kept by the engine: a reload shows it, and it is there to pick for the next item.
  await page.reload()
  await expect(card.getByText(epic)).toBeVisible()
  const epics = (await (await request.get('/api/boards/main/epics')).json()) as {
    epics: { title: string }[]
  }
  expect(epics.epics.map((e) => e.title)).toContain(epic)
})

test('a field changed in the detail leaves its line in Activity at once, and the others as they were', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
  const title = `Fields ${Date.now()}`
  const ref = await createThroughApi(request, title)
  for (const name of ['First', 'Second'])
    await request.post('/api/boards/main/epics', { data: { title: `${name} ${title}` } })
  await page.goto('/')
  const card = page.getByRole('article', { name: title })
  await reloadUntilVisible(page, card)
  await card.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog')
  // Behind the dialog the board is hidden from roles, not from sight.
  const behind = page.getByRole('article', { name: title, includeHidden: true })
  const activity = dialog.getByRole('region', { name: 'Activity' })
  const epic = dialog.getByRole('button', { name: 'Epic' })
  for (const name of ['First', 'Second']) {
    await epic.click()
    await page.getByRole('option', { name: `${name} ${title}` }).click()
    await expect(epic).toContainText(name)
    await expect(activity.getByRole('listitem').first()).toContainText(`${name} ${title}`)
    await expect(behind.getByText(`${name} ${title}`)).toBeVisible()
  }
  await dialog.getByRole('button', { name: 'Due date' }).click()
  await page.locator('[data-reka-calendar-cell-trigger]:not([data-outside-view])').first().click()
  await expect(activity.getByRole('listitem').first()).toContainText(/Due \d{4}-\d{2}-01/)
  await expect(epic).toContainText('Second')
  await dialog.getByRole('button', { name: `Estimate of ${ref}` }).click()
  await page.getByRole('menuitemcheckbox').first().click()
  await expect(activity.getByRole('listitem').first()).toContainText('Estimated at')
  await expect(epic).toContainText('Second')
  await expect(behind.getByText(`Second ${title}`)).toBeVisible()

  // Changed elsewhere while it is open: it comes in with the board's next read.
  const { epics } = (await (await request.get('/api/boards/main/epics')).json()) as {
    epics: { ref: string; title: string }[]
  }
  await request.put(`/api/boards/main/items/${ref}/epic`, {
    data: { epic: epics.find((e) => e.title === `First ${title}`)?.ref },
  })
  await expect(epic).toContainText('First', { timeout: 15_000 })
})

test('a long Activity shows its newest five, and the rest on asking', async ({ page, request }) => {
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
  const title = `Busy ${Date.now()}`
  const ref = await createThroughApi(request, title)
  const epics: string[] = []
  for (const name of ['First', 'Second']) {
    const made = await request.post('/api/boards/main/epics', {
      data: { title: `${name} ${title}` },
    })
    epics.push(((await made.json()) as { ref: string }).ref)
  }
  for (let i = 0; i < 7; i++) {
    const put = await request.put(`/api/boards/main/items/${ref}/epic`, {
      data: { epic: epics[i % 2] },
    })
    expect(put.ok(), await put.text()).toBe(true)
  }
  await page.goto('/')
  const card = page.getByRole('article', { name: title })
  await reloadUntilVisible(page, card)
  await card.getByRole('button', { name: title, exact: true }).click()
  const activity = page.getByRole('dialog').getByRole('region', { name: 'Activity' })
  await expect(activity.getByRole('listitem')).toHaveCount(5)
  await activity.getByRole('button', { name: /^Show \d+ earlier$/ }).click()
  await expect.poll(() => activity.getByRole('listitem').count()).toBeGreaterThanOrEqual(7)
  await activity.getByRole('button', { name: 'Show fewer' }).click()
  await expect(activity.getByRole('listitem')).toHaveCount(5)
})

// D220: the cards shown narrow to what is typed or picked, and nothing else changes.
test('cards narrow by words, epic, category and tag, and come back when cleared', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'makes epics of its own (D207)')
  const stamp = Date.now()
  const api = async <T>(method: 'post' | 'patch' | 'put', path: string, data: object) => {
    const res = await request[method](`/api/boards/main${path}`, { data })
    expect(res.ok(), await res.text()).toBe(true)
    return (await res.json()) as T
  }
  const epic = await api<{ ref: string }>('post', '/epics', { title: `Money ${stamp}` })
  const category = await api<{ id: string }>('post', '/roadmap/categories', {
    name: `Journey ${stamp}`,
  })
  await api('patch', `/roadmap/epics/${epic.ref}`, { tag: 'MMP', category: category.id })
  const invoice = `Invoice ${stamp}`
  const login = `Login ${stamp}`
  await api('put', `/items/${await createThroughApi(request, invoice)}/epic`, { epic: epic.ref })
  await createThroughApi(request, login)

  await page.goto('/')
  const first = page.getByRole('article', { name: invoice })
  const second = page.getByRole('article', { name: login })
  await reloadUntilVisible(page, first)
  await expect(second).toBeVisible()
  const search = page.getByRole('textbox', { name: 'Search cards' })
  await search.fill(`${stamp} LOGIN`)
  await expect(first).toHaveCount(0)
  await expect(second).toBeVisible()
  await expect(page.getByRole('region', { name: /^To Do/ }).getByText(/^1 of \d+$/)).toBeVisible()

  const bar = page.getByRole('search', { name: 'Filter cards' })
  for (const [label, option] of [
    ['Epic', `Money ${stamp}`],
    ['Category', `Journey ${stamp}`],
    ['Tag', 'MMP'],
  ] as const) {
    await bar.getByRole('button', { name: 'Clear filters' }).click()
    await expect(second).toBeVisible()
    await bar.getByRole('button', { name: label, exact: true }).click()
    await page.getByRole('option', { name: option }).click()
    await page.keyboard.press('Escape')
    await expect(first).toBeVisible()
    await expect(second).toHaveCount(0)
  }
})

// D219: how long a card sat somewhere shows on it once that is too long, and in its detail.
test('a card too long in its column says so, and its detail how long it was in each', async ({
  page,
  request,
}) => {
  const title = `Slow ${Date.now()}`
  const ref = await createThroughApi(request, title)
  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: 'refining' },
  })
  expect(moved.ok()).toBe(true)
  // Days cannot pass in a test; which cards are late is the server's to say.
  await page.route('**/api/boards/*/board', async (route) => {
    const res = await route.fetch()
    await route.fulfill({
      response: res,
      json: { ...((await res.json()) as object), stale: { [ref]: 4 } },
    })
  })
  await page.goto('/')
  const card = page.getByRole('article', { name: title })
  await reloadUntilVisible(page, card)
  await card.getByText('4d', { exact: true }).hover()
  await expect(page.getByRole('tooltip')).toContainText('In Refining for 4 working days')
  await card.getByRole('button', { name: title, exact: true }).click()
  const times = page.getByRole('dialog').getByRole('region', { name: 'Time in status' })
  await expect(times.getByRole('listitem')).toHaveText([/^\s*To Do/, /^\s*Refining/])
  await page.mouse.move(0, 0)
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await page.getByRole('dialog').getByText('4d', { exact: true }).hover()
  await expect(page.getByRole('tooltip')).toContainText('In Refining for 4 working days')
})

// D231: the board's numbers, down to the cards behind them.
test('the statistics count a finished card, and the week it was done in opens it', async ({
  page,
  request,
}) => {
  const title = `Counted ${Date.now()}`
  const ref = await createThroughApi(request, title)
  for (const [from, to] of [
    ['to-do', 'refining'],
    ['refining', 'done'],
  ]) {
    const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
      data: { from, to },
    })
    expect(moved.ok()).toBe(true)
  }
  await page.goto('/')
  await page.getByRole('button', { name: 'View' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Statistics' }).click()
  await expect(page.getByRole('heading', { name: 'Statistics' })).toBeVisible()
  const weeks = page.getByRole('region', { name: 'Done per week' })
  await weeks.getByRole('button', { name: /done$/ }).last().click()
  await weeks.getByRole('button', { name: new RegExp(title) }).click()
  await expect(page.getByRole('dialog').getByText(title).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('region', { name: 'Time in each status' }).getByText('Refining'),
  ).toBeVisible()
  // The page is in the address, so it opens straight from it.
  await page.reload()
  await expect(weeks).toBeVisible()
  // The logo goes back to the board.
  await page.getByRole('button', { name: 'Souzu', exact: true }).click()
  await expect(page).not.toHaveURL(/view=/)
  await expect(page.getByRole('region', { name: 'To Do' })).toBeVisible()
})

// D222: a slip is taken back with the keyboard, and leaves nothing behind.
test('Undo puts a dragged card back where it was, and Redo sends it again', async ({
  page,
  request,
}) => {
  const stamp = Date.now()
  const [first, second] = [`Slip a ${stamp}`, `Slip b ${stamp}`]
  const ref = await createThroughApi(request, first)
  await createThroughApi(request, second)
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  const refining = page.getByRole('region', { name: /^Refining/ })
  await reloadUntilVisible(page, toDo.getByRole('article', { name: second }))
  const ours = async (): Promise<string[]> =>
    (
      await toDo
        .getByRole('article')
        .evaluateAll((cards) => cards.map((c) => c.getAttribute('aria-label') ?? ''))
    ).filter((t) => [first, second].includes(t))
  const detail = async () =>
    (await (await request.get(`/api/boards/main/items/${ref}`)).json()) as {
      item: { status: string }
      comments: unknown[]
      statusHistory: { status: string }[]
    }
  const before = await detail()

  await toDo.getByRole('article', { name: first }).dragTo(refining)
  await expect.poll(async () => (await detail()).comments.length).toBe(before.comments.length + 1)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(ours).toEqual([first, second])
  await expect.poll(detail).toMatchObject({
    item: { status: 'to-do' },
    comments: before.comments,
    statusHistory: before.statusHistory,
  })

  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(refining.getByRole('article', { name: first })).toBeVisible()
  await expect.poll(async () => (await detail()).item.status).toBe('refining')
})

// D223: work began before anyone moved the card.
test('when an item entered a status can be corrected in its detail', async ({ page, request }) => {
  const title = `Began earlier ${Date.now()}`
  await createThroughApi(request, title)
  await page.goto('/')
  const card = page.getByRole('button', { name: title, exact: true })
  await reloadUntilVisible(page, card)
  await card.click()
  const times = page.getByRole('dialog').getByRole('region', { name: 'Time in status' })
  await expect(times.getByRole('listitem')).toHaveText(/<1m/)
  await times.getByRole('button', { name: 'Correct the times' }).click()
  // A day of last month: always in the past, and on the calendar one page back.
  const entered = times.getByRole('group', { name: 'Entered To Do' })
  await entered.getByRole('button', { name: /^Day/ }).click()
  await page.getByRole('button', { name: /previous month|previous page/i }).click()
  await page.locator('[data-reka-calendar-cell-trigger]:not([data-outside-view])').first().click()
  await times.getByRole('button', { name: 'Save' }).click()
  await expect(times.getByRole('listitem')).toHaveText(/\d+d/)
})

// D232: a board that keeps acceptance criteria apart from the description, turned on for it.
test('a card gets acceptance criteria of its own once the board has them on', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'a tracker with text fields has its own')
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Planning' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('switch', { name: 'Acceptance criteria' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  const title = `Agreed ${Date.now()}`
  await createThroughApi(request, title)
  const card = page.getByRole('article', { name: title })
  await reloadUntilVisible(page, card)
  await card.getByRole('button', { name: title, exact: true }).click()
  await dialog.getByRole('button', { name: 'Add acceptance criteria' }).click()
  await dialog.getByRole('textbox', { name: 'Acceptance criteria' }).fill('Loads in a second')
  await dialog.getByRole('button', { name: 'Save' }).click()
  const criteria = dialog.getByRole('region', { name: 'Acceptance criteria' })
  await expect(criteria).toContainText('Loads in a second')
  // Above the description, so what is agreed on is read first (D237).
  const above = await criteria.boundingBox()
  const below = await dialog.getByRole('region', { name: 'Description' }).boundingBox()
  expect(above?.y).toBeLessThan(below?.y ?? 0)
  await page.reload()
  await card.getByRole('button', { name: title, exact: true }).click()
  await expect(criteria).toContainText('Loads in a second')
  // Off again, as the other tests have it.
  const { version } = (await (await request.get('/api/boards/main/planning')).json()) as {
    version: number
  }
  const off = await request.put('/api/boards/main/planning', {
    data: { version, acceptanceCriteria: false },
  })
  expect(off.ok(), await off.text()).toBe(true)
})

// D228: a day it is due on the card, red once past.
test('a card is given a due date in its detail, and wears it on the board', async ({
  page,
  request,
}) => {
  const title = `Due ${Date.now()}`
  await createThroughApi(request, title)
  await page.goto('/')
  const card = page.getByRole('article', { name: title })
  await reloadUntilVisible(page, card)
  await card.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Due date' }).click()
  await page.getByRole('button', { name: /previous year/i }).click()
  await page.locator('[data-reka-calendar-cell-trigger]:not([data-outside-view])').first().click()
  const due = dialog.getByRole('button', { name: /^Due date: \d{4}-\d{2}-01$/ })
  await expect(due).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await card.getByText(/ 1, \d{4}$/).hover()
  await expect(page.getByRole('tooltip')).toContainText('Was due')

  // Taken off again.
  await card.getByRole('button', { name: title, exact: true }).click()
  await due.click()
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Due date', exact: true })).toBeVisible()
})

// D229: what a Chinese Jira account exports, looked over and brought in.
test('the cards of a Jira export come in with their refs, after a look at what is what', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'a board that keeps its own cards')
  const n = Date.now() % 1_000_000
  const csv = [
    '摘要,議題索引鍵,議題類型,狀態,狀態類別,截止日期,標籤,標籤,描述,自訂欄位 (驗收條件),父系索引鍵',
    `帳務 ${n},CDPP-${n}1,大型工作,待辦事項,待辦事項,,,,,,`,
    `"發票, 寄信",CDPP-${n}2,故事,驗證中,進行中,31/十二月/30 12:00 上午,MVP,web,h2. 目標,* 手機可用,CDPP-${n}1`,
  ].join('\n')
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Import from Jira' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import from Jira' })
  await dialog
    .getByLabel('Jira export')
    .setInputFiles({ name: 'Jira.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(dialog.getByRole('combobox', { name: '大型工作 comes in as' })).toHaveText('Epic')
  await expect(dialog.getByRole('checkbox', { name: /驗收條件/ })).toBeChecked()
  const status = dialog.getByRole('combobox', { name: '驗證中 goes to' })
  await expect(status).toHaveText('In Progress')
  await status.click()
  await page.getByRole('option', { name: 'Refining' }).click()
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(dialog.getByRole('status')).toContainText(
    'Brought in 1 card, 0 tasks and 1 new epic.',
  )
  await dialog
    .getByRole('contentinfo')
    .or(dialog)
    .getByRole('button', { name: 'Close' })
    .last()
    .click()
  const card = page
    .getByRole('region', { name: /^Refining/ })
    .getByRole('article', { name: '發票, 寄信' })
    .filter({ hasText: `CDPP-${n}2` })
  await expect(card).toContainText(`帳務 ${n}`)
  await expect(card).toContainText('Dec 31, 2030')
})

// D181: a person adds a task to an item by hand, for an agent (To Do) or for a person (Manual).
test('a person adds tasks to an item by hand', async ({ page, request }) => {
  const title = `Hand tasks ${Date.now()}`
  await createThroughApi(request, title)
  await page.goto('/')
  const card = page.getByRole('button', { name: title, exact: true })
  await reloadUntilVisible(page, card)
  await card.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('No tasks yet.')).toBeVisible()

  await dialog.getByRole('button', { name: 'Add task' }).click()
  const form = dialog.getByRole('group', { name: 'New task' })
  await expect(form.getByRole('button', { name: 'Add' })).toBeDisabled()
  await form.getByLabel('Title').fill('Ask the designer')
  await form.getByLabel('Details').fill('Which colours does the *logo* use?')
  await form.getByLabel('Starts in').click()
  await page.getByRole('option', { name: 'Manual' }).click()
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(form).toBeHidden()
  const task = dialog.getByRole('listitem', { name: 'Task Ask the designer' })
  await expect(task).toContainText('Manual')
  await expect(task).toContainText('human')
  await expect(dialog.getByText(/Added the task/)).toBeVisible()

  await dialog.getByRole('button', { name: 'Add task' }).click()
  await form.getByLabel('Title').fill('Resize the logo')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(dialog.getByRole('listitem', { name: 'Task Resize the logo' })).toContainText(
    'To Do',
  )
  await expect(dialog.getByRole('listitem', { name: /^Task / })).toHaveCount(2)
})

const DOT_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'

// Playwright cannot put a file on the system clipboard, so the event carries one, the way the
// browser's own does for a screenshot.
const putImage = (editor: Locator, type: 'paste' | 'drop', name: string): Promise<void> =>
  editor.evaluate(
    (el, [type, name, png]) => {
      const data = new DataTransfer()
      const bytes = Uint8Array.from(atob(png!), (ch) => ch.charCodeAt(0))
      data.items.add(new File([bytes], name!, { type: 'image/png' }))
      // A drop lands where the pointer is; ProseMirror ignores one outside the text.
      const box = el.getBoundingClientRect()
      const init = {
        bubbles: true,
        cancelable: true,
        clientX: box.left + box.width / 2,
        clientY: box.top + 10,
      }
      el.dispatchEvent(
        type === 'paste'
          ? new ClipboardEvent('paste', { ...init, clipboardData: data })
          : new DragEvent('drop', { ...init, dataTransfer: data }),
      )
    },
    [type, name, DOT_PNG],
  )

const loaded = (image: Locator): Promise<void> =>
  expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1)

test("an image pasted or dropped into an item's or a task's editor is attached and shown, and a comment wears its writer's face", async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'stubs a signed-in writer onto a SQLite board')
  test.setTimeout(60_000)
  const title = `e2e paste ${Date.now()}`
  const ref = await createThroughApi(request, title)
  const added = await request.post(`/api/boards/main/items/${ref}/tasks`, {
    data: { title: 'Pasted task', body: '', status: 'to-do' },
  })
  expect(added.ok()).toBe(true)
  // Without sign-in a comment has no writer's name; give the people's ones the board's person.
  const face = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="teal"/></svg>')}`
  await page.route('**/api/boards/*/people', (route) =>
    route.fulfill({ json: [{ id: 'acc-1', name: 'Eli Ye', avatar: face }] }),
  )
  type Said = { author: string; authorName?: string }
  await page.route(/\/api\/boards\/[^/]+\/(items|tasks)\/[^/]+(\/comments)?$/, async (route) => {
    const method = route.request().method()
    if (method !== 'GET' && !route.request().url().endsWith('/comments')) return route.fallback()
    const res = await route.fetch()
    const read = (await res.json()) as Said & { comments?: Said[] }
    for (const c of read.comments ?? [read]) if (c.author === 'human') c.authorName = 'Eli Ye'
    await route.fulfill({ response: res, json: read })
  })
  await page.goto('/')
  const card = page.getByRole('button', { name: title, exact: true })
  await reloadUntilVisible(page, card)
  await card.click()
  const dialog = page.getByRole('dialog')
  const attachments = dialog.getByRole('region', { name: 'Attachments' })

  // A screenshot pasted into a comment goes up as an attachment and lands in the text.
  const comment = dialog.getByLabel('Add a comment')
  await comment.click()
  await page.keyboard.type('See this:')
  await putImage(comment, 'paste', 'shot.png')
  await expect(attachments.getByRole('link', { name: 'shot.png' })).toBeVisible()
  await expect(comment.locator('img')).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Comment', exact: true }).click()
  const said = dialog.getByRole('article', { name: 'Comment by Eli Ye' })
  await loaded(said.locator('.markdown img'))
  await expect(said.getByRole('img', { name: 'Eli Ye' })).toHaveAttribute('src', face)
  // A click shows it full size in the page rather than in a new tab.
  const tabs = page.context().pages().length
  await said.locator('.markdown img').click()
  const full = page.getByRole('dialog', { name: 'shot.png' })
  await loaded(full.getByRole('img', { name: 'shot.png' }))
  expect(page.context().pages()).toHaveLength(tabs)
  // The dimmed page around it closes it, as Esc does.
  await page.mouse.click(5, (page.viewportSize()?.height ?? 600) - 5)
  await expect(full).toBeHidden()
  await expect(dialog).toBeVisible()

  // Dropped into the body while editing, the same.
  await dialog.getByRole('button', { name: 'Edit' }).click()
  await putImage(dialog.getByRole('textbox', { name: 'Description' }), 'drop', 'dropped.png')
  await expect(attachments.getByRole('link', { name: 'dropped.png' })).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: 'Description' }).locator('img')).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('button', { name: 'Edit' })).toBeVisible()
  await loaded(dialog.locator('.markdown img').first())

  // A task's comment and body attach to the task itself.
  await dialog.getByRole('listitem', { name: 'Task Pasted task' }).getByRole('button').click()
  const task = page.getByRole('dialog').last()
  const taskComment = task.getByLabel('Add a comment')
  await taskComment.click()
  await putImage(taskComment, 'paste', 'task-shot.png')
  await expect(taskComment.locator('img')).toHaveCount(1)
  await task.getByRole('button', { name: 'Comment', exact: true }).click()
  const taskSaid = task.getByRole('article', { name: 'Comment by Eli Ye' })
  await loaded(taskSaid.locator('.markdown img'))
  await expect(taskSaid.getByRole('img', { name: 'Eli Ye' })).toHaveAttribute('src', face)
  await taskSaid.locator('.markdown img').click()
  const taskFull = page.getByRole('dialog', { name: 'task-shot.png' })
  await loaded(taskFull.getByRole('img', { name: 'task-shot.png' }))
  expect(page.context().pages()).toHaveLength(tabs)
  await page.keyboard.press('Escape')
  await expect(taskFull).toBeHidden()
  await expect(task).toBeVisible()
  await task.getByRole('button', { name: 'Edit' }).click()
  await task.getByRole('textbox', { name: 'Description' }).click()
  await putImage(task.getByRole('textbox', { name: 'Description' }), 'paste', 'task-body.png')
  await expect(task.getByRole('textbox', { name: 'Description' }).locator('img')).toHaveCount(1)
  await task.getByRole('button', { name: 'Save' }).click()
  await expect(task.getByRole('button', { name: 'Edit' })).toBeVisible()
  await loaded(task.locator('.markdown img').first())
})

// A tall screenshot keeps its shape in the editor, whose flex column once stretched it to the
// width cap while the height cap squashed it; dragging its corner resizes it in proportion,
// and the width is saved after it as {width=N}.
test('an image keeps its proportions and can be dragged to a size that is saved', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'reads the stored body back from SQLite')
  const title = `e2e resize ${Date.now()}`
  const ref = await createThroughApi(request, title)
  await page.goto('/')
  const card = page.getByRole('button', { name: title, exact: true })
  await reloadUntilVisible(page, card)
  await card.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Edit' }).click()
  const body = dialog.getByRole('textbox', { name: 'Description' })
  await body.click()
  await body.evaluate((el) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 2400
    const bin = atob(canvas.toDataURL('image/png').split(',')[1]!)
    const data = new DataTransfer()
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0))
    data.items.add(new File([bytes], 'tall.png', { type: 'image/png' }))
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  })
  const image = body.locator('img')
  await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1600)
  const ratio = async (img: Locator): Promise<number> => {
    const box = (await img.boundingBox())!
    return box.width / box.height
  }
  expect(await ratio(image)).toBeCloseTo(2 / 3, 1)
  const before = (await image.boundingBox())!
  // Selected, the image is outlined and the rest of its line stays clear.
  await image.click()
  const box = body.locator('[data-resize-container]')
  await expect(box).toHaveClass(/ProseMirror-selectednode/)
  await expect(box).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await image.hover()
  const corner = body.locator('[data-resize-handle="bottom-right"]')
  await expect(corner).toBeVisible()
  const grip = (await corner.boundingBox())!
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x - 100, grip.y - 150, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await image.boundingBox())!.width).toBeLessThan(before.width - 50)
  expect(await ratio(image)).toBeCloseTo(2 / 3, 1)
  const dragged = Math.round((await image.boundingBox())!.width)

  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('button', { name: 'Edit' })).toBeVisible()
  const shown = dialog.locator('.markdown img')
  const stored = await request.get(`/api/boards/main/items/${ref}`)
  const { item } = (await stored.json()) as { item: { body: string } }
  const width = Number(/\{width=(\d+)\}/.exec(item.body)?.[1])
  expect(Math.abs(width - dragged)).toBeLessThanOrEqual(1)

  await expect.poll(() => shown.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1600)
  expect(Math.round((await shown.boundingBox())!.width)).toBe(width)
  expect(await ratio(shown)).toBeCloseTo(2 / 3, 1)

  // Editing again starts from the saved size.
  await dialog.getByRole('button', { name: 'Edit' }).click()
  await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1600)
  expect(Math.round((await image.boundingBox())!.width)).toBe(width)
})

// D74, D203: deleting an item asks first and takes it off for good; archiving takes it off the
// board, and the toast's Undo brings it back.
test('a person archives a card and undoes it, then deletes it for good', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'cards of its own, on any board')
  const title = `Short-lived ${Date.now()}`
  const made = await request.post('/api/boards/main/items', { data: { title, body: '' } })
  expect(made.ok()).toBe(true)
  await page.goto('/')
  const toDo = page.getByRole('region', { name: /^To Do/ })
  const card = toDo.getByRole('article', { name: title })
  await expect(card).toBeVisible()

  const open = async () => {
    await toDo.getByRole('button', { name: title, exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'More actions' }).click()
  }
  await open()
  await page.getByRole('menuitem', { name: 'Archive' }).click()
  await expect(card).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(card).toBeVisible()

  // Taken back with another card open by then, it returns just as soon.
  const other = `Beside it ${Date.now()}`
  await request.post('/api/boards/main/items', { data: { title: other, body: '' } })
  await page.reload()
  await open()
  await page.getByRole('menuitem', { name: 'Archive' }).click()
  await expect(card).toHaveCount(0)
  await toDo.getByRole('button', { name: other, exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('heading', { name: other })).toBeVisible()
  // Behind the dialog the toast is hidden from roles, not from the mouse.
  await page.getByRole('button', { name: 'Undo', includeHidden: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await expect(card).toBeVisible()

  await open()
  await page.getByRole('menuitem', { name: 'Delete item' }).click()
  await page.getByRole('button', { name: 'Delete for good' }).click()
  await expect(card).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('region', { name: /^To Do/ })).toBeVisible()
  await expect(page.getByRole('article', { name: title })).toHaveCount(0)
})

// D158: a board fed by issues, as far as the page can tell; the real ones are in issues.spec.
test('the Done button in a card asks what to leave on its issue, as moving it there does', async ({
  page,
  request,
}) => {
  const board = await addBoard(request, 'Issues')
  try {
    const title = `e2e from an issue ${Date.now()}`
    const at = `/api/boards/${board}/items`
    const made = await request.post(at, { data: { title } })
    const { ref } = (await made.json()) as { ref: string }
    await request.post(`${at}/${ref}/transition`, { data: { from: 'to-do', to: 'in-review' } })
    await page.route(`**/api/boards/${board}/board`, async (route) => {
      const response = await route.fetch()
      const json = { ...((await response.json()) as object), sourced: true }
      await route.fulfill({ response, json })
    })
    await page.route(`**${at}/${ref}/closing`, (route) =>
      route.fulfill({
        json: { issue: { name: '#12', url: 'https://x.test/12' }, draft: 'Did it' },
      }),
    )
    await page.goto(`/?board=${board}`)
    await page.getByRole('button', { name: title, exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: '→ Done' }).click()
    const asked = page.getByRole('dialog', { name: 'Close #12' })
    await expect(asked.getByRole('textbox', { name: 'Comment' })).toHaveValue('Did it')
    const sent = page.waitForRequest(`**${at}/${ref}/transition`)
    await asked.getByRole('button', { name: 'Close issue' }).click()
    expect((await sent).postDataJSON()).toMatchObject({ to: 'done', closing: 'Did it' })
    await expect(
      page.getByRole('region', { name: /^Done/ }).getByRole('article', { name: title }),
    ).toBeVisible()
  } finally {
    await removeBoard(request, board)
  }
})

// Closed from its card in the backlog, off the board: the row follows once the issue is closed.
test('a row of the backlog follows its card once its issue is closed', async ({
  page,
  request,
}) => {
  const board = await addBoard(request, 'Issue rows')
  try {
    const title = `e2e waiting issue ${Date.now()}`
    const at = `/api/boards/${board}/items`
    const made = await request.post(at, { data: { title, backlog: true } })
    const { ref } = (await made.json()) as { ref: string }
    await page.route(`**/api/boards/${board}/board`, async (route) => {
      const response = await route.fetch()
      const json = { ...((await response.json()) as object), sourced: true }
      await route.fulfill({ response, json })
    })
    await page.route(`**${at}/${ref}/closing`, (route) =>
      route.fulfill({
        json: { issue: { name: '#12', url: 'https://x.test/12' }, draft: 'Did it' },
      }),
    )
    await page.goto(`/?board=${board}&view=backlog`)
    const row = page.getByRole('listitem').filter({ hasText: title })
    await expect(row.getByText('To Do')).toBeVisible()
    await page.getByRole('button', { name: title, exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Move to' }).click()
    await page.getByRole('menuitem', { name: 'Done', exact: true }).click()
    await page
      .getByRole('dialog', { name: 'Close #12' })
      .getByRole('button', { name: 'Close issue' })
      .click()
    await expect(page.getByText(`${ref} moved to Done`, { exact: true })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    // Done, it is no longer among what waits to be planned.
    await expect(row).toHaveCount(0)
  } finally {
    await removeBoard(request, board)
  }
})

// What someone else saved while a person edits is never written over unseen: not even after a
// change beside the text brought it in.
test('an edit begun before someone else saved shows theirs before it replaces them', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'the same page on every tracker')
  const title = `e2e two editors ${Date.now()}`
  const made = await request.post('/api/boards/main/items', { data: { title, body: 'first text' } })
  const { ref } = (await made.json()) as { ref: string }
  const at = `/api/boards/main/items/${ref}`
  interface Unit {
    title: string
    body: string
    version: string
  }
  const item = async () => ((await (await request.get(at)).json()) as { item: Unit }).item
  const edit = async (path: string, was: Unit, body: string) => {
    const res = await request.patch(path, { data: { expectedVersion: was.version, body } })
    expect(res.ok(), await res.text()).toBe(true)
  }
  await page.goto('/')
  await page.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: ref })
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Title' }).fill(`${title} mine`)
  await edit(at, await item(), 'their text')
  await dialog.getByRole('button', { name: `Estimate of ${ref}` }).click()
  await page.getByRole('menuitemcheckbox').first().click()
  await expect(dialog.getByRole('region', { name: 'Activity' })).toBeVisible()
  await expect.poll(async () => 'estimate' in (await item())).toBe(true)
  await expect(dialog.getByRole('button', { name: `Estimate of ${ref}` })).not.toHaveText('None')
  await dialog.getByRole('button', { name: 'Save' }).click()
  const theirs = dialog.getByRole('region', { name: 'Their version' })
  await expect(theirs).toContainText('their text')
  await expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue(`${title} mine`)
  expect(await item()).toMatchObject({ title, body: 'their text' })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('heading', { name: `${title} mine` })).toBeVisible()
  await expect(theirs).toHaveCount(0)
  expect(await item()).toMatchObject({ title: `${title} mine`, body: 'first text' })

  // A task's too, where deleting a comment reads it again.
  const { ref: taskRef } = (await (
    await request.post(`${at}/tasks`, {
      data: { title: 'Paint', body: 'first task text', status: 'to-do' },
    })
  ).json()) as { ref: string }
  const taskAt = `/api/boards/main/tasks/${taskRef}`
  const task = async () => ((await (await request.get(taskAt)).json()) as { task: Unit }).task
  await request.post(`${taskAt}/comments`, { data: { body: 'passing note' } })
  await page.reload()
  await page.getByRole('button', { name: `${title} mine`, exact: true }).click()
  await page
    .getByRole('dialog')
    .getByRole('listitem', { name: 'Task Paint' })
    .getByRole('button')
    .click()
  const sub = page.getByRole('dialog', { name: taskRef })
  await sub.getByRole('button', { name: 'Edit', exact: true }).click()
  await sub.getByRole('textbox', { name: 'Title' }).fill('Paint it')
  await edit(taskAt, await task(), 'their task text')
  await sub.getByRole('button', { name: 'Delete comment' }).click()
  await sub.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(sub.getByText('No comments yet.')).toBeVisible()
  await sub.getByRole('button', { name: 'Save' }).click()
  const theirTask = sub.getByRole('region', { name: 'Their version' })
  await expect(theirTask).toContainText('their task text')
  await expect(sub.getByRole('textbox', { name: 'Title' })).toHaveValue('Paint it')
  await sub.getByRole('button', { name: 'Save' }).click()
  await expect(sub.getByRole('heading', { name: 'Paint it' })).toBeVisible()
  expect(await task()).toMatchObject({ title: 'Paint it', body: 'first task text' })
})

test('a card moved while it is being edited is no conflict: nobody touched its text', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'the same page on every tracker')
  const title = `e2e moved in edit ${Date.now()}`
  const made = await request.post('/api/boards/main/items', { data: { title, body: 'text' } })
  const { ref, status } = (await made.json()) as { ref: string; status: string }
  await page.goto('/')
  await page.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: ref })
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Title' }).fill(`${title} mine`)
  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: status, to: 'refining' },
  })
  expect(moved.ok(), await moved.text()).toBe(true)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('heading', { name: `${title} mine` })).toBeVisible()
  await expect(page.getByText('was changed by someone else')).toHaveCount(0)
})

test('removing the board on the page goes to another, whatever page it was on', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'the same page on every tracker')
  const id = await addBoard(request, 'Leaving')
  const epic = `Only here ${Date.now()}`
  const made = await request.post(`/api/boards/${id}/epics`, { data: { title: epic } })
  expect(made.ok(), await made.text()).toBe(true)
  await page.goto(`/?board=${id}&view=roadmap`)
  await expect(page.getByText(epic).first()).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Boards' }).click()
  const dialog = page.getByRole('dialog', { name: 'Boards' })
  await removeBoard(request, id)
  await page.route('**/api/boards', async (route) =>
    route.request().method() === 'PUT' ? route.fulfill({ json: { version: 1 } }) : route.continue(),
  )
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page).not.toHaveURL(new RegExp(`board=${id}`))
  await expect(page.getByText(epic)).toHaveCount(0)
})
