import { expect, test, type Page } from '@playwright/test'
import { addBoard, removeBoard } from './own-board'

const day = (offset: number): string => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// The menu at the end of an item's row in the Backlog page.
const moveTo = async (page: Page, region: string, title: string, place: string) => {
  await page
    .getByRole('region', { name: region })
    .getByRole('listitem')
    .filter({ hasText: title })
    .getByRole('button', { name: /^Move / })
    .click()
  await page.getByRole('menuitem', { name: place }).click()
}

// Back from the Backlog page to the board, a page each.
// The page picked from the View menu in the header: Board, Backlog or History.
const show = async (page: Page, name: 'Board' | 'Backlog' | 'History' | 'Statistics') => {
  await page.getByRole('button', { name: 'View' }).click()
  await page.getByRole('menuitemcheckbox', { name }).click()
}
const closeBacklog = async (page: Page) => {
  await show(page, 'Board')
  await expect(page.getByRole('heading', { name: 'Backlog', level: 2 })).toBeHidden()
}

// A local board's backlog and sprints (D201), on a board of its own: what it does to the board
// would show in the other specs.
test('a local board keeps a backlog, turns to sprints keeping its cards, and starts one on the dates picked', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'the backlog and sprints of souzu’s own')
  test.setTimeout(90_000)
  const board = await addBoard(request, 'Sprints')
  // A sprint's first and last day as saved, on this machine's calendar.
  const daysOf = async (sprint: string): Promise<string[]> => {
    const { sprints } = (await (await request.get(`/api/boards/${board}/sprints`)).json()) as {
      sprints: { name: string; startDate?: string; endDate?: string }[]
    }
    const found = sprints.find((s) => s.name === sprint)
    return [found?.startDate, found?.endDate].map((iso) => {
      const d = new Date(iso ?? '')
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    })
  }
  try {
    const login = (
      (await (
        await request.post(`/api/boards/${board}/items`, {
          data: { title: 'Login page', body: '' },
        })
      ).json()) as { ref: string }
    ).ref
    await page.goto(`/?board=${board}`)
    const toDo = page.getByRole('region', { name: /^To Do/ })
    await expect(toDo.getByRole('article', { name: 'Login page' })).toBeVisible()

    // Without sprints: the board and a backlog to keep things off it.
    await show(page, 'Backlog')
    // A page of its own, named in the address.
    await expect(page).toHaveURL(/view=backlog/)
    const plan = page.getByRole('main')
    const backlog = plan.getByRole('region', { name: 'Backlog' })
    await expect(plan.getByRole('button', { name: 'New sprint' })).toHaveCount(0)
    // The board's New item lives on its entry column; the Backlog page adds in place.
    await expect(page.getByRole('button', { name: 'New item' })).toHaveCount(0)
    await backlog.getByLabel('Title of the new item').fill('Docs')
    await backlog.getByRole('button', { name: 'Add' }).click()
    await expect(backlog.getByText('Docs')).toBeVisible()
    await backlog.getByLabel('Title of the new item').fill('Reports')
    await backlog.getByRole('button', { name: 'Add' }).click()
    await expect(backlog.getByText('Reports')).toBeVisible()
    // Dropped on the top half of Docs, Reports goes before it, and stays there.
    const order = async () =>
      (
        await backlog
          .getByRole('listitem')
          .evaluateAll((rows) => rows.map((r) => r.textContent ?? ''))
      ).flatMap((text) => /Docs|Reports/.exec(text) ?? [])
    await expect.poll(order).toEqual(['Docs', 'Reports'])
    await backlog
      .getByRole('listitem')
      .filter({ hasText: 'Reports' })
      .dragTo(backlog.getByRole('listitem').filter({ hasText: 'Docs' }), {
        targetPosition: { x: 40, y: 4 },
      })
    await expect.poll(order).toEqual(['Reports', 'Docs'])
    await page.reload()
    await expect.poll(order).toEqual(['Reports', 'Docs'])

    // A row opens its card, off the board as it is, and what is changed there shows on it.
    const detail = page.getByRole('dialog')
    for (const [from, to] of [
      ['Docs', 'Docs page'],
      ['Docs page', 'Docs'],
    ] as const) {
      await backlog.getByRole('button', { name: from, exact: true }).click()
      await detail.getByRole('button', { name: 'Edit', exact: true }).click()
      await detail.getByRole('textbox', { name: 'Title' }).fill(to)
      await detail.getByRole('button', { name: 'Save' }).click()
      await expect(detail.getByRole('heading', { name: to, exact: true })).toBeVisible()
      await detail.getByRole('button', { name: 'Close' }).click()
      await expect(detail).toHaveCount(0)
      await expect(backlog.getByRole('button', { name: to, exact: true })).toBeVisible()
    }

    // A search keeps what matches by title or ref, in any case, and clearing it brings all back.
    await plan.getByLabel('Search the backlog').fill('rep')
    await expect.poll(order).toEqual(['Reports'])
    await expect(
      plan.getByRole('region', { name: 'Board' }).getByText('Nothing here matches.'),
    ).toBeVisible()
    await plan.getByRole('button', { name: 'Clear the search' }).click()
    await expect.poll(order).toEqual(['Reports', 'Docs'])
    await moveTo(page, 'Board', 'Login page', 'Backlog')
    await expect(backlog.getByText('Login page')).toBeVisible()
    await moveTo(page, 'Backlog', 'Login page', 'Board')
    await closeBacklog(page)
    await expect(toDo.getByRole('article', { name: 'Login page' })).toBeVisible()
    await expect(toDo.getByRole('article', { name: 'Reports' })).toHaveCount(0)

    // Turned to sprints: Sprint 1 holds what the board did.
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('menuitem', { name: 'Planning' }).click()
    const planning = page.getByRole('dialog', { name: 'Planning' })
    await planning.getByRole('combobox', { name: 'Sprints' }).click()
    await page.getByRole('option', { name: '1 week' }).click()
    await planning.getByRole('button', { name: 'Save' }).click()
    await expect(planning).toBeHidden()
    await expect(page.getByText('Sprint 1', { exact: true })).toBeVisible()
    await expect(toDo.getByRole('article', { name: 'Login page' })).toBeVisible()
    await expect(toDo.getByRole('article', { name: 'Reports' })).toHaveCount(0)

    // A new sprint is offered the week after Sprint 1, so the next ones can be laid out ahead;
    // Reports is planned into it.
    await show(page, 'Backlog')
    await plan.getByRole('button', { name: 'New sprint' }).click()
    const fresh = page.getByRole('dialog', { name: 'New sprint' })
    await expect(fresh.getByLabel('Name')).toHaveValue('Sprint 2')
    // From the working day after Sprint 1's end to a Friday (D234).
    const [, ends] = await daysOf('Sprint 1')
    const offered = (await (
      await request.get(`/api/boards/${board}/sprints/days?after=${ends}`)
    ).json()) as { start: string; end: string }
    expect(new Date(`${offered.end}T00:00`).getDay()).toBe(5)
    await fresh.getByRole('button', { name: 'Save' }).click()
    const next = plan.getByRole('region', { name: 'Sprint 2' })
    await expect(next).toBeVisible()
    expect(await daysOf('Sprint 2')).toEqual([offered.start, offered.end])
    await moveTo(page, 'Backlog', 'Reports', 'Sprint 2')
    await expect(next.getByText('Reports')).toBeVisible()
    await closeBacklog(page)

    // Completing carries what is not done to Sprint 2; with none under way the board
    // shows it, for people to look over before it starts (D234).
    await page.getByRole('button', { name: 'Complete sprint' }).click()
    const complete = page.getByRole('dialog', { name: 'Complete Sprint 1' })
    await expect(complete.getByRole('combobox')).toHaveText('Sprint 2')
    await complete.getByRole('button', { name: 'Complete sprint' }).click()
    await expect(page.getByText('Not started')).toBeVisible()
    await expect(toDo.getByRole('article', { name: 'Login page' })).toBeVisible()
    await expect(toDo.getByRole('article', { name: 'Reports' })).toBeVisible()

    // Started two days late after a holiday, and run two weeks though sprints here run one:
    // the first day, then the last, on the calendar.
    await page.getByRole('button', { name: 'Start sprint' }).click()
    const starting = page.getByRole('dialog', { name: 'Start Sprint 2' })
    const fromToday = (await (
      await request.get(`/api/boards/${board}/sprints/days?from=${day(0)}`)
    ).json()) as { end: string }
    expect(new Date(`${fromToday.end}T00:00`).getDay()).toBe(5)
    await starting.getByRole('button', { name: 'Sprint days' }).click()
    const cell = (d: string) => page.locator(`[data-value="${d}"]:not([data-outside-view])`)
    await cell(day(10)).click()
    await cell(day(23)).click()
    await expect(starting.getByRole('button', { name: 'Sprint days' })).toContainText('14 days')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Sprint days' })).toHaveCount(0)
    await starting.getByRole('button', { name: 'Start sprint' }).click()
    await expect(page.getByText('Not started')).toHaveCount(0)
    await expect(page.getByText('Sprint 2', { exact: true })).toBeVisible()
    await expect(toDo.getByRole('article', { name: 'Login page' })).toBeVisible()
    await expect(toDo.getByRole('article', { name: 'Reports' })).toBeVisible()
    expect(await daysOf('Sprint 2')).toEqual([day(10), day(23)])

    // Login page done, Sprint 2 complete: the History page has it under Sprint 2, archived it
    // leaves for the Archived section, found there by a search, and restored it comes back.
    await request.post(`/api/boards/${board}/items/${login}/transition`, {
      data: { from: 'to-do', to: 'done' },
    })
    // None is planned after Sprint 2, so the dialog offers to make one for what is not done.
    await page.reload()
    await page.getByRole('button', { name: 'Complete sprint' }).click()
    const last = page.getByRole('dialog', { name: 'Complete Sprint 2' })
    await expect(last.getByRole('combobox')).toHaveText('Sprint 3 (new)')
    await last.getByRole('button', { name: 'Complete sprint' }).click()
    await expect(page.getByText('1 unfinished item went to Sprint 3.').first()).toBeVisible()
    await show(page, 'Backlog')
    const made = plan.getByRole('region', { name: 'Sprint 3' })
    await expect(made.getByText('Reports')).toBeVisible()
    await show(page, 'History')
    await expect(page).toHaveURL(/view=history/)
    const history = page.getByRole('main')
    const done2 = history.getByRole('region', { name: 'Sprint 2' })
    await done2.getByRole('button', { name: 'Sprint 2' }).click()
    await expect(done2.getByText('Login page')).toBeVisible()
    await expect(history.getByRole('region', { name: 'Sprint 1' })).toBeVisible()
    // A finished card opens too.
    await done2.getByRole('button', { name: 'Login page', exact: true }).click()
    await expect(
      page.getByRole('dialog').getByRole('heading', { name: 'Login page' }),
    ).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await done2.getByRole('button', { name: `Archive ${login}` }).click()
    await expect(done2.getByText('Login page')).toHaveCount(0)
    const shelf = history.getByRole('region', { name: 'Archived' })
    await expect(shelf.getByText('1 items')).toBeVisible()
    await history.getByLabel('Search the history').fill('login')
    await expect(shelf.getByText('Login page')).toBeVisible()
    await shelf.getByRole('button', { name: 'Restore' }).click()
    await expect(done2.getByText('Login page')).toBeVisible()
    await history.getByRole('button', { name: 'Clear the search' }).click()

    // Turned back to no sprints from the Backlog page, which follows at once: nothing there can
    // be started any more, and History lists what is in done.
    await show(page, 'Backlog')
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('menuitem', { name: 'Planning' }).click()
    await planning.getByRole('combobox', { name: 'Sprints' }).click()
    await page.getByRole('option', { name: 'No sprints, a backlog only' }).click()
    await planning.getByRole('button', { name: 'Save' }).click()
    await expect(planning).toBeHidden()
    await expect(plan.getByRole('region', { name: 'Sprint 3' })).toHaveCount(0)
    await expect(plan.getByRole('button', { name: 'Start' })).toHaveCount(0)
    await expect(plan.getByRole('region', { name: 'Board' })).toBeVisible()
    await expect(plan.getByRole('region', { name: 'Backlog' }).getByText('Reports')).toBeVisible()

    // An item made on the board, archived from its own menu, leaves the board for History's
    // Archived section.
    await request.post(`/api/boards/${board}/items`, { data: { title: 'Stale idea', body: '' } })
    await show(page, 'Board')
    await toDo.getByRole('button', { name: 'Stale idea', exact: true }).click()
    await detail.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Archive' }).click()
    await expect(toDo.getByRole('article', { name: 'Stale idea' })).toHaveCount(0)
    await show(page, 'History')
    await history.getByRole('button', { name: 'Archived' }).click()
    await expect(shelf.getByText('Stale idea')).toBeVisible()
  } finally {
    await removeBoard(request, board)
  }
})

// D235, D236: cards estimated in the backlog, by a scale of sizes, add up in the statistics of
// the sprint they were planned in, beside the one that came in after it started.
test('cards are estimated in sizes, and the statistics say what became of the sprint', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'the sprints and estimates of souzu’s own')
  const board = await addBoard(request, 'Estimates')
  const at = `/api/boards/${board}`
  const post = async <T>(path: string, data: unknown): Promise<T> => {
    const res = await request.post(at + path, { data })
    expect(res.ok()).toBe(true)
    return (await res.json()) as T
  }
  try {
    const { version } = (await (await request.get(`${at}/planning`)).json()) as { version?: number }
    const saved = await request.put(`${at}/planning`, {
      data: { version, sprintWeeks: 1 },
    })
    expect(saved.ok()).toBe(true)
    // Turning sprints on starts Sprint 1 empty: Sprint 2 is the one planned here.
    const one = (
      (await (await request.get(`${at}/sprints`)).json()) as { sprints: { id: string }[] }
    ).sprints[0]
    const two = await post<{ id: string }>('/sprints', {})
    const refs: string[] = []
    for (const title of ['Login page', 'Reports'])
      refs.push((await post<{ ref: string }>('/items', { title, backlog: true })).ref)
    await post('/sprints/move', { refs, sprint: two.id })
    await post(`/sprints/${one?.id}/complete`, { to: 'backlog' })

    await page.goto(`/?board=${board}&view=backlog`)
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('menuitem', { name: 'Planning' }).click()
    const planning = page.getByRole('dialog', { name: 'Planning' })
    await planning.getByRole('combobox', { name: 'Estimates' }).click()
    await page.getByRole('option', { name: 'XS, S, M, L, XL' }).click()
    await planning.getByRole('button', { name: 'Save' }).click()
    await expect(planning).toBeHidden()

    // From its row, then from the card itself: 3 and 5 points.
    const plan = page.getByRole('main').getByRole('region', { name: 'Sprint 2' })
    await plan.getByRole('button', { name: `Estimate of ${refs[0]}` }).click()
    await page.getByRole('menuitemcheckbox', { name: /^M/ }).click()
    await expect(plan.getByText('2 items, 3 points')).toBeVisible()
    await plan.getByRole('button', { name: 'Reports', exact: true }).click()
    const detail = page.getByRole('dialog')
    await detail.getByRole('button', { name: `Estimate of ${refs[1]}` }).click()
    await page.getByRole('menuitemcheckbox', { name: /^L/ }).click()
    await expect(
      detail
        .getByRole('button', { name: `Estimate of ${refs[1]}` })
        .getByText('L', { exact: true }),
    ).toBeVisible()
    await detail.getByRole('button', { name: 'Close' }).click()
    await expect(plan.getByText('2 items, 8 points')).toBeVisible()

    await post(`/sprints/${two.id}/start`, {})
    await post('/items', { title: 'Urgent fix' })
    await post(`/items/${refs[0]}/transition`, { from: 'to-do', to: 'done' })
    await show(page, 'Board')
    await expect(page.getByRole('article', { name: 'Reports' }).getByText('L')).toBeVisible()

    await show(page, 'Statistics')
    const cards = page.getByRole('region', { name: 'Cards', exact: true })
    await expect(cards.getByRole('list', { name: 'Done' })).toContainText('Login page')
    const open = cards.getByRole('list', { name: 'Still open' })
    await expect(open).toContainText('Reports')
    await expect(open.getByRole('listitem').filter({ hasText: 'Urgent fix' })).toContainText(
      'Added mid-sprint',
    )
    const chart = page.getByRole('region', { name: 'Planned and done' })
    await expect(
      chart.getByRole('button', { name: 'Sprint 2: 2 planned, 1 added mid-sprint, 1 card done' }),
    ).toBeVisible()
    // D239: the cards of the sprint picked, and a row per sprint, as the page counts them.
    const exported = async (which: 'first' | 'last'): Promise<string> => {
      await page.getByRole('button', { name: 'Export' }).click()
      const [file] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('menuitem', { name: 'Download CSV' })[which]().click(),
      ])
      const { readFile } = await import('node:fs/promises')
      return readFile(await file.path(), 'utf8')
    }
    const itsCards = await exported('first')
    expect(itsCards).toContain(`Sprint 2,${refs[0]},Login page,Done,Done,3,,`)
    expect(itsCards).toContain(`Sprint 2,${refs[1]},Reports,Still open,To Do,5,,`)
    expect(await exported('last')).toMatch(/^Sprint 2,Under way,.*,2,1,0,1,2,8,0,0,3,5,1\r$/m)
    await chart.getByRole('tab', { name: 'Points' }).click()
    await expect(
      chart.getByRole('button', { name: 'Sprint 2: 8 planned, 0 added mid-sprint, 3 points done' }),
    ).toBeVisible()
    await cards.getByRole('button', { name: /Reports/ }).click()
    await expect(detail.getByRole('heading', { name: 'Reports' })).toBeVisible()
  } finally {
    await removeBoard(request, board)
  }
})

// The History page opened straight from its address waits for the board before reading it.
test('the History page opens straight from its address', async ({ page }) => {
  await page.goto('/?view=history')
  await expect(page.getByRole('textbox', { name: 'Search the history' })).toBeVisible()
  await expect(page.getByText(/not valid JSON|after JSON/)).toHaveCount(0)
})

// D214: a Jira board with neither sprints nor a backlog offers an admin to turn the backlog on,
// after saying what it changes. The call is answered here rather than by Jira: turning it on for
// real is the jira-cloud contract test's, which turns it back off, while the other Jira specs
// share the project.
test('a Jira board without a backlog offers to turn it on in Jira', async ({ page }) => {
  test.skip(test.info().project.name !== 'jira', 'a Jira board with its backlog off')
  await page.goto('/')
  await page.getByRole('button', { name: 'View' }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Backlog' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Turn on the backlog…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Turn on the backlog?' })
  await expect(dialog).toContainText('for everyone on its project')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()

  let asked = false
  await page.route('**/api/boards/main/backlog/enable', async (route) => {
    asked = true
    await route.fulfill({ json: { ok: true } })
  })
  await page.getByRole('button', { name: 'View' }).click()
  await page.getByRole('menuitem', { name: 'Turn on the backlog…' }).click()
  await dialog.getByRole('button', { name: 'Turn on' }).click()
  await expect(dialog).toBeHidden()
  expect(asked).toBe(true)
})

// A search reads the closed sprints nobody opened too, and still shows them after a change.
test('archiving one of the cards a search of the history found keeps the others', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'the sprints of souzu’s own')
  const board = await addBoard(request, 'Found')
  const at = `/api/boards/${board}`
  try {
    const { version } = (await (await request.get(`${at}/planning`)).json()) as { version?: number }
    await request.put(`${at}/planning`, { data: { version, sprintWeeks: 1 } })
    const refs: string[] = []
    for (const title of ['Login page', 'Login form']) {
      const made = await request.post(`${at}/items`, { data: { title } })
      const { ref } = (await made.json()) as { ref: string }
      await request.post(`${at}/items/${ref}/transition`, { data: { from: 'to-do', to: 'done' } })
      refs.push(ref)
    }
    const { sprints } = (await (await request.get(`${at}/sprints`)).json()) as {
      sprints: { id: string }[]
    }
    const closed = await request.post(`${at}/sprints/${sprints[0]?.id}/complete`, {
      data: { to: 'backlog' },
    })
    expect(closed.ok(), await closed.text()).toBe(true)

    await page.goto(`/?board=${board}&view=history`)
    await page.getByLabel('Search the history').fill('login')
    const sprint = page.getByRole('region', { name: 'Sprint 1' })
    await expect(sprint.getByText('Login form')).toBeVisible()
    await sprint.getByRole('button', { name: `Archive ${refs[0]}` }).click()
    await expect(
      page.getByRole('region', { name: 'Archived' }).getByText('Login page'),
    ).toBeVisible()
    await expect(sprint.getByText('Login form')).toBeVisible()
    await expect(sprint.getByText('Login page')).toHaveCount(0)
  } finally {
    await removeBoard(request, board)
  }
})

// The page is read on opening; turned to sprints meanwhile, it counts by the sprint at once.
test('the statistics follow a board turned to sprints while they are open', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'the sprints of souzu’s own')
  const board = await addBoard(request, 'Counted')
  try {
    await page.goto(`/?board=${board}&view=statistics`)
    await expect(page.getByRole('heading', { name: 'Done per week' })).toBeVisible()
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('menuitem', { name: 'Planning' }).click()
    const planning = page.getByRole('dialog', { name: 'Planning' })
    await planning.getByRole('combobox', { name: 'Sprints' }).click()
    await page.getByRole('option', { name: '1 week' }).click()
    await planning.getByRole('button', { name: 'Save' }).click()
    await expect(planning).toBeHidden()
    await expect(page.getByRole('heading', { name: 'Planned and done' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Done per week' })).toHaveCount(0)
  } finally {
    await removeBoard(request, board)
  }
})
