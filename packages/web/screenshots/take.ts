// Takes the user docs' screenshots into packages/docs/public/images: `pnpm docs:screenshots`
// after `pnpm build`. It starts an engine of its own on a throwaway folder, has the agent in
// agent.mjs work story.ts's cards through two months of sprints, and photographs the pages.
// `pnpm docs:screenshots board roadmap` keeps only the pictures named.
import { chromium, type Browser, type Locator, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  ASKED,
  BACKLOG,
  CARDS,
  CATEGORIES,
  CHAT,
  CURRENT,
  EPICS,
  HOLIDAYS,
  JIRA_CHOICES,
  JIRA_EXPORT,
  NEXT,
  NOW,
  PAST,
  PEOPLE,
  PHASES,
  TAGS,
  type Card,
  type Epic,
} from './story.ts'

const here = import.meta.dirname
const root = resolve(here, '../../..')
const images = join(root, 'packages/docs/public/images')
const only = process.argv.slice(2)
const PORT = 8798
const BASE = `http://localhost:${PORT}`
const PASSWORD = 'docs screenshots'

const dir = mkdtempSync(join(tmpdir(), 'souzu-docs-'))
const clockFile = join(dir, 'clock')
const setClock = (iso: string): void =>
  writeFileSync(clockFile, String(Date.parse(iso) - Date.now()))
const weeksBefore = (weeks: number, day: number, time: string): string => {
  // The Monday of NOW's week, back so many weeks, on a weekday counted from it.
  const at = new Date(NOW)
  at.setUTCDate(at.getUTCDate() - 2 - weeks * 7 + day)
  return `${at.toISOString().slice(0, 10)}T${time}:00Z`
}

const storyFile = join(dir, 'story.json')
writeFileSync(storyFile, JSON.stringify({ cards: CARDS, chat: CHAT }))
const config = join(dir, 'souzu.config.jsonc')
writeFileSync(
  config,
  JSON.stringify({
    dataDir: './data',
    server: { port: PORT },
    // Two months pass in a minute: a session must outlive them.
    auth: { plugin: '@souzu/auth-builtin', session: { ttl: 'never' } },
  }),
)
setClock(weeksBefore(PAST.length, 0, '08:00'))

const engine = spawn(
  process.execPath,
  [
    '--import',
    join(here, 'clock.mjs'),
    join(root, 'packages/cli/dist/index.mjs'),
    'start',
    '--config',
    config,
  ],
  {
    cwd: root,
    env: {
      ...process.env,
      TZ: 'UTC',
      SOUZU_DEMO_CLOCK: clockFile,
      // The stand-in claude the E2E runs on, for the Agents page's check.
      PATH: `${join(here, '../e2e/bin')}:${process.env['PATH'] ?? ''}`,
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  },
)

let cookie = ''
async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`)
  const set = res.headers.get('set-cookie')
  if (set !== null) cookie = set.split(';')[0] ?? ''
  return JSON.parse(text) as T
}
const board = <T>(method: string, path: string, body?: unknown): Promise<T> =>
  send<T>(method, `/boards/main${path}`, body)
async function save(path: string, body: object): Promise<void> {
  const { version } = await send<{ version?: number }>('GET', path)
  await send('PUT', path, { ...(version === undefined ? {} : { version }), ...body })
}
async function until(what: string, holds: () => Promise<boolean>): Promise<void> {
  for (let tries = 0; tries < 150; tries++) {
    if (await holds()) return
    await sleep(200)
  }
  throw new Error(`never happened: ${what}`)
}

interface Listed {
  columns: { status: string; items: { ref: string }[] }[]
  running: string[]
  approvals: unknown[]
}
const listed = (): Promise<Listed> => board<Listed>('GET', '/board')
const statusOf = async (ref: string): Promise<string | undefined> =>
  (await listed()).columns.find((c) => c.items.some((i) => i.ref === ref))?.status

async function move(ref: string, to: string): Promise<void> {
  await board('POST', `/items/${ref}/transition`, { from: await statusOf(ref), to })
}
// The cards are sent into a status an agent watches, and come out of it at another one.
async function work(refs: string[], into: string, out: string): Promise<void> {
  for (const ref of refs) await move(ref, into)
  await until(`${refs.join(', ')} in ${out}`, async () => {
    const at = await listed()
    const there = at.columns.find((c) => c.status === out)?.items.map((i) => i.ref) ?? []
    return refs.every((r) => there.includes(r)) && at.running.length === 0
  })
}

const epics = {} as Record<Epic, string>
const people: Record<string, string> = {}
const refs: Record<string, string> = {}
async function make(card: Card, backlog = true): Promise<string> {
  const { ref } = await board<{ ref: string }>('POST', '/items', {
    title: card.title,
    body: card.body ?? '',
    backlog,
  })
  refs[card.title] = ref
  if (card.epic) await board('PUT', `/items/${ref}/epic`, { epic: epics[card.epic] })
  if (card.points) await board('PUT', `/items/${ref}/estimate`, { estimate: card.points })
  if (card.who) await board('PUT', `/items/${ref}/assignee`, { assignee: people[card.who] })
  if (card.due) await board('PUT', `/items/${ref}/due`, { dueDate: card.due })
  return ref
}
const refOf = (title: string): string => {
  const ref = refs[title]
  if (ref === undefined) throw new Error(`no card called ${title}`)
  return ref
}

async function setUp(): Promise<void> {
  await until('the engine answers', async () =>
    fetch(`${BASE}/api/health`).then(
      (r) => r.ok,
      () => false,
    ),
  )
  const token = readFileSync(join(dir, 'data/setup-token'), 'utf8').trim()
  await send('POST', '/auth/setup', { token, username: PEOPLE[0].username, password: PASSWORD })
  for (const p of PEOPLE.slice(1)) await send('POST', '/accounts', { ...p, password: PASSWORD })
  for (const a of await send<{ userId: string; username: string }[]>('GET', '/accounts'))
    people[a.username] = a.userId

  await save('/boards/main/tracker', {
    plugin: '@souzu/sqlite',
    options: { refPrefix: 'SHOP' },
  })
  await save('/instance', {
    instance: { poll: { intervalSeconds: 1 }, limits: { maxConcurrentRuns: 20 } },
  })
  await save('/agents', {
    agents: { claude: { plugin: join(here, 'agent.mjs'), options: { story: storyFile } } },
  })
  const { flow } = await board<{ flow: { workflow: object } }>('GET', '/flow')
  const { templates } = await board<{ templates: { id: string; prompt: string }[] }>('GET', '/flow')
  const prompt = (id: string): string => templates.find((t) => t.id === id)?.prompt ?? ''
  await save('/boards/main/flow', {
    flow: {
      ...flow,
      rules: [
        {
          id: 'split',
          watch: 'ready-to-split',
          agent: 'claude',
          prompt: prompt('split'),
          outcomes: { succeeded: 'split-review', needs_input: 'needs-answers' },
        },
        {
          id: 'execute',
          watch: 'in-progress',
          agent: 'claude',
          prompt: prompt('execute'),
          outcomes: { succeeded: 'in-review', blocked_manual: 'blocked', needs_input: 'blocked' },
        },
      ],
    },
  })
  await send('POST', '/engine/resume')

  for (const [key, title] of Object.entries(EPICS))
    epics[key as Epic] = (await board<{ ref: string }>('POST', '/epics', { title })).ref
  for (const { name, epics: under } of CATEGORIES) {
    const { id } = await board<{ id: string }>('POST', '/roadmap/categories', { name })
    for (const e of under)
      await board('PATCH', `/roadmap/epics/${epics[e]}`, {
        category: id,
        ...(TAGS[e] ? { tag: TAGS[e] } : {}),
      })
  }
  for (const [e, phases] of Object.entries(PHASES))
    for (const [type, start, end] of phases)
      await board('POST', '/roadmap/phases', { epic: epics[e as Epic], type, start, end })
  const map = await board<{ version?: number; settings: object }>('GET', '/roadmap')
  await board('PUT', '/roadmap/settings', {
    ...(map.version === undefined ? {} : { version: map.version }),
    settings: { ...map.settings, holidays: HOLIDAYS },
  })
}

const sprint = async (weeks: number, name: string, goal?: string): Promise<string> =>
  (
    await board<{ id: string }>('POST', '/sprints', {
      name,
      ...(goal === undefined ? {} : { goal }),
      startDate: weeksBefore(weeks, 0, '00:00'),
      endDate: weeksBefore(weeks, 4, '23:59'),
    })
  ).id
const plan = (id: string, of: string[]): Promise<unknown> =>
  board('POST', '/sprints/move', { refs: of, sprint: id })
const start = (id: string, weeks: number): Promise<unknown> =>
  board('POST', `/sprints/${id}/start`, {
    startDate: weeksBefore(weeks, 0, '00:00'),
    endDate: weeksBefore(weeks, 4, '23:59'),
  })

async function playPast(): Promise<void> {
  let id = ''
  let carried: string[] = []
  for (const [n, { cards, late, again, left }] of PAST.entries()) {
    const weeks = PAST.length - n
    const day = (d: number, time: string): void => setClock(weeksBefore(weeks, d, time))
    day(0, '08:30')
    const planned: string[] = []
    for (const c of cards) if (c.title !== late) planned.push(await make(c, n > 0))
    if (n === 0) {
      // Turning sprints on starts the first one with what is on the board.
      await save('/boards/main/planning', { sprintWeeks: 1 })
      const { sprints } = await board<{ sprints: { id: string }[] }>('GET', '/sprints')
      id = sprints[0]?.id ?? ''
    } else {
      await plan(id, planned)
      await start(id, weeks)
    }
    const all = [...carried, ...planned]
    if (late !== undefined) {
      day(1, '15:00')
      const ref = await make(cards.find((c) => c.title === late)!)
      await plan(id, [ref])
      all.push(ref)
    }
    const staying = left === undefined ? undefined : refOf(left)
    const fresh = all.filter((r) => !carried.includes(r))
    // With a late card, which came in on Tuesday, everything is worked from then on.
    if (late === undefined) day(0, '09:30')
    else day(1, '16:00')
    await work(fresh, 'ready-to-split', 'split-review')
    day(2, '09:00')
    const going = fresh.filter((r) => r !== staying)
    await work(going, 'in-progress', 'in-review')
    day(3, '10:00')
    if (again !== undefined) {
      await board('POST', `/items/${refOf(again)}/comments`, {
        body: 'Please cover the empty case too.',
      })
      await work([refOf(again)], 'in-progress', 'in-review')
    }
    day(3, '15:00')
    for (const r of going) await move(r, 'done')
    for (const r of carried) {
      await work([r], 'in-progress', 'in-review')
      await move(r, 'done')
    }
    day(4, '16:30')
    const next = await sprint(weeks - 1, `Sprint ${n + 2}`)
    await board('POST', `/sprints/${id}/complete`, { to: 'sprint', sprint: next })
    id = next
    carried = staying === undefined ? [] : [staying]
  }

  // The sprint under way.
  setClock(weeksBefore(0, 0, '08:30'))
  await board('PATCH', `/sprints/${id}`, { goal: 'Nobody loses a cart' })
  const made: string[] = []
  for (const c of CURRENT) if (!c.late) made.push(await make(c))
  await plan(id, made)
  await start(id, 0)
  await save('/instance', {
    instance: { poll: { intervalSeconds: 1 }, limits: { maxConcurrentRuns: 4 } },
  })
  const [old] = carried
  for (const c of CURRENT) {
    if (c.entered === '') continue
    setClock(c.entered)
    if (c.late) await plan(id, [await make(c)])
    const ref = refOf(c.title)
    if (c.at === 'refining') {
      await move(ref, 'refining')
      continue
    }
    if (c.at === 'needs-answers') {
      await work([ref], 'ready-to-split', 'needs-answers')
      continue
    }
    await work([ref], 'ready-to-split', 'split-review')
    if (c.at === 'split-review' || c.at === 'in-progress') continue
    await work([ref], 'in-progress', c.at === 'blocked' ? 'blocked' : 'in-review')
    if (c.at === 'done') await move(ref, 'done')
  }
  if (old !== undefined) {
    setClock('2026-12-08T16:00:00Z')
    await work([old], 'in-progress', 'in-review')
    await move(old, 'done')
  }
  const next = await sprint(-1, `Sprint ${PAST.length + 2}`)
  const planned: string[] = []
  for (const c of NEXT) planned.push(await make(c))
  await plan(next, planned)
  for (const c of BACKLOG) await make(c)

  // Last, as these two keep their agents: from here on the clock only runs.
  setClock(new Date(Date.parse(NOW) - 4 * 60_000).toISOString())
  const working = CURRENT.filter((c) => c.at === 'in-progress').map((c) => refOf(c.title))
  for (const r of working) await move(r, 'in-progress')
  await until('both agents at work', async () => {
    const at = await listed()
    return working.every((r) => at.running.includes(r)) && at.approvals.length === 1
  })
}

// What Add agent starts a Claude Code agent with.
const CLAUDE = {
  permissions: 'allowlist',
  auth: 'inherit-login',
  allowedTools: [
    'Read',
    'Edit',
    'Write',
    'Glob',
    'Grep',
    'Bash(git:*)',
    'Bash(node:*)',
    'WebSearch',
    'WebFetch',
  ],
}

const WIDE = { width: 1440, height: 900 }
const taken: string[] = []

async function photograph(browser: Browser): Promise<void> {
  const context = await browser.newContext({
    viewport: WIDE,
    deviceScaleFactor: 2,
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'light',
    reducedMotion: 'reduce',
  })
  const [name = '', value = ''] = cookie.split('=')
  await context.addCookies([{ name, value, url: BASE }])
  const page = await context.newPage()
  await page.clock.install({ time: new Date(NOW) })
  // Encodes to WebP, a third of the PNG.
  const encoder = await browser.newPage()

  const shoot = async (file: string, of: Page | Locator = page): Promise<void> => {
    if (only.length > 0 && !only.includes(file)) return
    await sleep(500)
    const png = await of.screenshot({ animations: 'disabled' })
    const webp = await encoder.evaluate(async (data) => {
      const img = new Image()
      img.src = `data:image/png;base64,${data}`
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      canvas.getContext('2d')!.drawImage(img, 0, 0)
      return canvas.toDataURL('image/webp', 0.88).split(',')[1] ?? ''
    }, png.toString('base64'))
    mkdirSync(images, { recursive: true })
    writeFileSync(join(images, `${file}.webp`), Buffer.from(webp, 'base64'))
    taken.push(file)
  }
  const open = async (view: string, size = WIDE): Promise<void> => {
    await page.setViewportSize(size)
    await page.goto(`${BASE}/?board=main&view=${view}`)
    await page.getByRole('button', { name: 'View' }).waitFor()
    await sleep(1200)
  }
  const dialog = page.getByRole('dialog').first()
  const setting = async (called: string, height = 900): Promise<Locator> => {
    await open('board', { width: 1440, height })
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('menuitem', { name: called, exact: true }).click()
    await dialog.waitFor()
    await sleep(1000)
    return dialog
  }
  const card = async (title: string, height = 900): Promise<Locator> => {
    await open('board', { width: 1440, height })
    await page.getByRole('button', { name: title, exact: true }).click()
    await dialog.getByText(title, { exact: true }).first().waitFor()
    await sleep(1000)
    return dialog
  }

  // From the first column that waits for someone, five of them.
  await open('board', { width: 1580, height: 620 })
  await page
    .getByRole('region', { name: /^Needs Answers/ })
    .evaluate((column) => column.scrollIntoView({ inline: 'start' }))
  await shoot('board')

  await shoot('split-review', await card('Pay again after a failed payment', 960))
  await shoot('card', await card('Keep the cart after signing in', 960))
  await shoot('answer', await card('Export orders to CSV', 820))
  await shoot('approval', await card('Ask for a phone number only when the courier needs it', 740))

  await open('backlog', { width: 1280, height: 1000 })
  await shoot('backlog')
  await open('board')
  await page.getByRole('button', { name: 'Complete sprint' }).click()
  await dialog.waitFor()
  await shoot('complete-sprint', dialog)
  await open('history', { width: 1280, height: 620 })
  await page.getByRole('button', { name: /Sprint 8/ }).click()
  await shoot('history')
  await open('roadmap', { width: 1440, height: 550 })
  await shoot('roadmap')
  await open('statistics', { width: 1280, height: 780 })
  await shoot('statistics')
  await page.setViewportSize({ width: 1280, height: 750 })
  await page.getByText('Last 8 sprints').evaluate((e) => e.scrollIntoView({ block: 'start' }))
  await shoot('statistics-sprints')

  await open('board', { width: 1440, height: 760 })
  await page.getByRole('button', { name: 'Open the assistant' }).click()
  const chat = page.getByRole('dialog', { name: 'Assistant' })
  await chat.getByRole('textbox', { name: 'Message' }).fill(ASKED)
  await chat.getByRole('textbox', { name: 'Message' }).press('Enter')
  await chat.getByRole('button', { name: 'Confirm' }).waitFor()
  await shoot('assistant', chat)

  await shoot('planning', await setting('Planning'))
  await shoot('accounts', await setting('Accounts'))
  await shoot('export-settings', await setting('Export settings'))

  await page.route('**/tracker/choices', (route) => route.fulfill({ json: JIRA_CHOICES }))
  const tracker = await setting('Tracker', 1200)
  await tracker.getByRole('combobox').first().click()
  await page.getByRole('option', { name: /^Jira/ }).click()
  await tracker.getByLabel('Jira URL').fill('https://acme.atlassian.net')
  await tracker.getByLabel('Email').fill('souzu@acme.example')
  await tracker.getByLabel('API token').fill('not a token')
  await tracker.getByLabel('Project key').fill('WEB')
  await tracker.getByLabel('Project key').blur()
  await sleep(1500)
  await shoot('tracker-jira', tracker)

  const jira = await setting('Import from Jira', 1100)
  await jira.getByLabel('Jira export').setInputFiles({
    name: 'jira-export.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(JIRA_EXPORT),
  })
  await jira.getByRole('region', { name: 'Statuses' }).waitFor()
  await shoot('import-jira', jira)

  // The settings pages show the agents a reader would have, not the one that played the story.
  await save('/agents', {
    agents: {
      claude: { plugin: '@souzu/claude-cli', options: CLAUDE },
      reviewer: { plugin: '@souzu/claude-cli', options: { ...CLAUDE, model: 'opus' } },
    },
  })
  await shoot('agents', await setting('Agents', 1000))
  const workflow = await setting('Workflow', 760)
  await shoot('workflow', workflow)
  await page.setViewportSize({ width: 1440, height: 1400 })
  await shoot('rule', workflow.getByLabel('execute', { exact: true }))
}

const browser = await chromium.launch()
try {
  await setUp()
  await playPast()
  console.log('The board is set; taking the pictures.')
  await photograph(browser)
  console.log(`${taken.length} pictures in ${images}`)
} finally {
  await browser.close()
  engine.kill('SIGTERM')
  await sleep(500)
  rmSync(dir, { recursive: true, force: true })
}
