import { expect, test, type Page } from '@playwright/test'
import { addBoard, removeBoard } from './own-board'

// D238: every page and dialog holds on a phone. Nothing sticks out of the window, and nothing but
// the board's columns and the roadmap (both .scrollbar-always) scrolls sideways: a box that quietly does hides what is
// past its edge. A new page is added here.
const sideways = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const found: string[] = []
    const say = (e: Element, why: string) =>
      found.push(
        `${why}: <${e.tagName.toLowerCase()}> ${(e.textContent ?? '').trim().slice(0, 50)}`,
      )
    for (const e of document.querySelectorAll('*')) {
      if (e.closest('.scrollbar-always, svg, .sr-only') !== null) continue
      const box = e.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) continue
      const scrolls = /auto|scroll/.test(getComputedStyle(e).overflowX)
      if (scrolls && e.scrollWidth > e.clientWidth + 1) say(e, 'scrolls sideways')
      if (box.right > window.innerWidth + 1) say(e, 'past the edge')
    }
    return found
  })

test('every page and dialog fits a phone', async ({ page, request }) => {
  test.skip(test.info().project.name !== 'sqlite', 'the layout is the same on every tracker')
  test.setTimeout(90_000)
  const board = await addBoard(request, 'Phone')
  const send = async <T>(method: 'POST' | 'PUT', path: string, data: unknown): Promise<T> => {
    const res = await request.fetch(`/api/boards/${board}${path}`, { method, data })
    expect(res.ok(), await res.text()).toBe(true)
    return (await res.json()) as T
  }
  try {
    const { version } = (await (await request.get(`/api/boards/${board}/planning`)).json()) as {
      version?: number
    }
    await send('PUT', '/planning', { version, sprintWeeks: 1, acceptanceCriteria: true })
    // Everything a card can wear at once, under names as long as real ones.
    const title = 'Customers can pay again after a failed payment'
    const epic = await send<{ ref: string }>('POST', '/epics', {
      title: 'Payments that never fail on the first of the month',
    })
    const wear = async (ref: string) => {
      await send('PUT', `/items/${ref}/epic`, { epic: epic.ref })
      await send('PUT', `/items/${ref}/estimate`, { estimate: 13 })
      await send('PUT', `/items/${ref}/due`, { dueDate: '2025-01-31' })
      await send('PUT', `/items/${ref}/hold`, {})
    }
    const { ref } = await send<{ ref: string }>('POST', '/items', { title })
    await wear(ref)
    // Beside it, one with nothing on and one under a short epic: every row is as tall.
    const plain = await send<{ ref: string }>('POST', '/items', { title: 'Plain' })
    const short = await send<{ ref: string }>('POST', '/items', { title: 'Short' })
    const login = await send<{ ref: string }>('POST', '/epics', { title: 'Login' })
    await send('PUT', `/items/${short.ref}/epic`, { epic: login.ref })
    const finished = await send<{ ref: string }>('POST', '/items', { title: `${title}, done` })
    await wear(finished.ref)
    await send('POST', `/items/${finished.ref}/transition`, { from: 'to-do', to: 'done' })

    await page.setViewportSize({ width: 360, height: 740 })
    // All of them in one go, rather than the first that does not fit.
    const misfits: Record<string, string[]> = {}
    const fits = async (what: string): Promise<void> => {
      let found = await sideways(page)
      // An opening dialog or menu is still moving.
      for (let tries = 0; found.length > 0 && tries < 10; tries++) {
        await page.waitForTimeout(200)
        found = await sideways(page)
      }
      if (found.length > 0) misfits[what] = found.slice(0, 6)
    }
    for (const view of ['backlog', 'history', 'roadmap', 'statistics', 'board']) {
      await page.goto(`/?board=${board}&view=${view}`)
      await expect(page.getByRole('button', { name: 'View' })).toBeVisible()
      if (view !== 'board' && view !== 'history' && view !== 'roadmap')
        await expect(page.getByText(title, { exact: true }).first()).toBeVisible()
      if (view === 'backlog') {
        // Not squeezed out by its badges either.
        const box = await page.getByRole('button', { name: title, exact: true }).boundingBox()
        expect(box?.width).toBeGreaterThan(150)
        for (const width of [430, 360]) {
          await page.setViewportSize({ width, height: 740 })
          const heights = await Promise.all(
            [ref, plain.ref, short.ref].map(
              async (r) =>
                (await page.getByRole('listitem').filter({ hasText: r }).boundingBox())?.height,
            ),
          )
          expect(new Set(heights).size, `rows ${heights.join(', ')} tall at ${width}`).toBe(1)
        }
      }
      await fits(view)
    }

    const dialog = page.getByRole('dialog')
    for (const at of [
      'Workflow',
      'Planning',
      'Repositories',
      'Agents',
      'Assistant',
      'Tracker',
      'Store',
      'Import from Jira',
      'Boards',
      'General',
      'Export settings',
      'Import settings',
    ]) {
      await page.getByRole('button', { name: 'Settings' }).click()
      await fits('the gear menu')
      await page.getByRole('menuitem', { name: at }).click()
      await expect(dialog).toBeVisible()
      await expect(dialog.getByText(/^Loading/)).toHaveCount(0)
      await page.waitForTimeout(300)
      await fits(at)
      await page.goto(`/?board=${board}`)
    }

    await page.getByRole('button', { name: title, exact: true }).click()
    await expect(dialog.getByRole('region', { name: 'Acceptance criteria' })).toBeVisible()
    await fits('a card')
    await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
    await expect(dialog.getByRole('textbox', { name: 'Description' })).toBeVisible()
    await fits('a card being edited')
    const at = `/api/boards/${board}/items/${ref}`
    const { item } = (await (await request.get(at)).json()) as { item: { version: string } }
    const saved = await request.patch(at, {
      data: { expectedVersion: item.version, title: `${title}, and be told`, body: 'Theirs' },
    })
    expect(saved.ok(), await saved.text()).toBe(true)
    await dialog.getByRole('textbox', { name: 'Title' }).fill('Mine')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog.getByRole('region', { name: 'Their version' })).toBeVisible()
    await fits('a card someone else changed meanwhile')
    expect(misfits).toEqual({})
  } finally {
    await removeBoard(request, board)
  }
})

// A phase fills a phone's timeline, so a finger that scrolls lands on one: it must not take the
// phase along, which would change its days on the tracker too. A tap still picks it.
test.describe('with a finger', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 740 } })
  test('a swipe over a phase scrolls the roadmap and a tap picks it', async ({ page, request }) => {
    test.skip(test.info().project.name !== 'sqlite', 'the layout is the same on every tracker')
    const board = await addBoard(request, 'Finger')
    const at = `/api/boards/${board}`
    const day = (offset: number): string =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
    try {
      const made = await request.post(`${at}/epics`, { data: { title: 'Payments' } })
      const epic = ((await made.json()) as { ref: string }).ref
      const days = { start: day(-10), end: day(40) }
      const added = await request.post(`${at}/roadmap/phases`, {
        data: { epic, type: 'dev', ...days },
      })
      expect(added.ok(), await added.text()).toBe(true)
      await page.goto(`/?board=${board}&view=roadmap`)
      const frame = page.getByRole('region', { name: 'Roadmap' })
      const phase = frame.getByRole('img', { name: /^Dev / })
      await expect(phase).toBeVisible()
      const box = await phase.boundingBox()
      const y = (box?.y ?? 0) + (box?.height ?? 0) / 2
      const before = await frame.evaluate((e) => e.scrollLeft)

      const touch = await page.context().newCDPSession(page)
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
        touch.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: x === undefined ? [] : [{ x, y }],
        })
      await send('touchStart', 310)
      for (let x = 300; x >= 200; x -= 10) await send('touchMove', x)
      await send('touchEnd')
      await expect.poll(() => frame.evaluate((e) => e.scrollLeft)).toBeGreaterThan(before + 40)
      const picked = page.getByRole('toolbar', { name: 'Selected phase' })
      await expect(picked).toBeHidden()

      await page.touchscreen.tap(250, y)
      await expect(picked).toBeVisible()
      const map = (await (await request.get(`${at}/roadmap`)).json()) as {
        epics: { phases: { start: string; end: string }[] }[]
      }
      expect(map.epics.flatMap((e) => e.phases)).toEqual([expect.objectContaining(days)])
    } finally {
      await removeBoard(request, board)
    }
  })
})
