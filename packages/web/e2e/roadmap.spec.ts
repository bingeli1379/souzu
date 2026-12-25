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
})
