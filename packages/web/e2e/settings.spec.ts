import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { addBoard, removeBoard } from './own-board'

// W4a (D91): a status added on the settings page is a column on the board once saved. Added
// after the others, so no other test's columns move.
test('a status added on the settings page shows on the board once saved', async ({ page }) => {
  const name = `Spec Check ${Date.now()}`
  await page.goto('/')
  await expect(page.getByRole('region', { name: /^Refining/ })).toBeVisible()

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Workflow' }).click()
  const dialog = page.getByRole('dialog', { name: 'Workflow' })
  await expect(dialog.getByRole('listitem', { name: 'Refining' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Add a status' }).click()
  const added = dialog.getByRole('listitem', { name: 'New status' })
  await added.getByLabel('Name').fill(name)
  const station = dialog.getByRole('listitem', { name })
  // The id follows the name until the status is saved.
  await expect(station.getByLabel('ID')).toHaveValue(name.toLowerCase().replaceAll(' ', '-'))
  // On Jira a status is one of the project's; KAN's Story type has Manual to spare.
  if (test.info().project.name === 'jira') {
    await station.getByLabel('Tracker status').click()
    await page.getByRole('option', { name: 'Manual' }).click()
  }
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByRole('region', { name: new RegExp(`^${name}`) })).toBeVisible()
})

// D219: how long a card may sit in a status is set on it, and emptied for never.
test('the days before a status flags its cards are kept, and cleared for never', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'adds a status of its own')
  const name = `Spec Late ${Date.now()}`
  await page.goto('/')
  const dialog = page.getByRole('dialog', { name: 'Workflow' })
  const days = dialog.getByRole('listitem', { name }).getByLabel('Flag after')
  const open = async () => {
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('menuitem', { name: 'Workflow' }).click()
  }
  const save = async () => {
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
  }
  await open()
  await dialog.getByRole('button', { name: 'Add a status' }).click()
  await dialog.getByRole('listitem', { name: 'New status' }).getByLabel('Name').fill(name)
  await expect(days).toHaveValue('')
  await days.fill('5')
  await days.blur()
  await save()
  await open()
  await expect(days).toHaveValue('5')
  await days.fill('')
  await days.blur()
  await save()
  await open()
  await expect(days).toHaveValue('')
})

test('an ID already taken is flagged as typed, and a new ID carries what points at it', async ({
  page,
}) => {
  const stamp = Date.now()
  const first = `Spec First ${stamp}`
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Workflow' }).click()
  const dialog = page.getByRole('dialog', { name: 'Workflow' })
  const save = dialog.getByRole('button', { name: 'Save' })
  await dialog.getByRole('button', { name: 'Add a status' }).click()
  await dialog.getByRole('listitem', { name: 'New status' }).getByLabel('Name').fill(first)
  const station = dialog.getByRole('listitem', { name: first })
  await station.getByLabel('ID').fill('refining')
  await expect(station.getByText('Another status has this ID')).toBeVisible()
  await expect(save).toBeDisabled()
  await station.getByLabel('ID').fill(`spec-first-${stamp}`)
  await expect(station.getByText('Another status has this ID')).toBeHidden()
  await expect(save).toBeEnabled()

  // KAN's one spare status went to the test before; the rest needs stations of its own.
  if (test.info().project.name !== 'sqlite') {
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    return
  }
  const second = `Spec Second ${stamp}`
  await dialog.getByRole('button', { name: 'Add a status' }).click()
  await dialog.getByRole('listitem', { name: 'New status' }).getByLabel('Name').fill(second)
  await dialog.getByRole('listitem', { name: second }).getByLabel('Buttons').click()
  await page.getByRole('option', { name: first }).click()
  await page.keyboard.press('Escape')
  // Saved with the button still on the old ID, the server would refuse it.
  await station.getByLabel('ID').fill(`spec-renamed-${stamp}`)
  await save.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('region', { name: new RegExp(`^${first}`) })).toBeVisible()
})

// W4b (D94): a save shows in the history with what it changed, and an older version restored
// into the form saves as a new one. A prompt, since the fake runner never reads it.
test('the history shows what a save changed, and restoring saves the older one again', async ({
  page,
}) => {
  const prompt = `Spec prompt ${Date.now()}`
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Workflow' }).click()
  const dialog = page.getByRole('dialog', { name: 'Workflow' })
  const back = dialog.getByRole('button', { name: 'Back to the form' })
  await expect(back).toBeHidden()
  const rule = dialog.getByRole('region', { name: 'Rules' }).getByRole('listitem').first()
  const id = await rule.getByLabel('Name').inputValue()
  await rule.getByLabel('Prompt').fill(prompt)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Workflow' }).click()
  await dialog.getByRole('button', { name: 'History' }).click()
  await expect(back).toBeVisible()
  const newest = dialog.getByRole('region', { name: 'History' }).getByRole('listitem').first()
  await expect(newest.getByText('In use')).toBeVisible()
  await newest.getByText(`Rule ${id} prompt changed`).click()
  await expect(newest.getByText(prompt)).toBeVisible()
  const label = await newest.getAttribute('aria-label')
  const version = Number(label?.replace('Version ', ''))

  await dialog
    .getByRole('listitem', { name: `Version ${version - 1}` })
    .getByRole('button', { name: 'Restore' })
    .click()
  await expect(dialog.getByText(`Version ${version - 1} is in the form`)).toBeVisible()
  await expect(rule.getByLabel('Prompt')).not.toHaveValue(prompt)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Workflow' }).click()
  await dialog.getByRole('button', { name: 'History' }).click()
  const restored = dialog.getByRole('listitem', { name: `Version ${version + 1}` })
  await expect(restored.getByText('In use')).toBeVisible()
  await expect(restored.getByText(`Rule ${id} prompt changed`)).toBeVisible()
})

// W6a (D105): what the instance runs on is edited on the General page, saved in the store and
// followed at once. Put back as it was, since every other test polls on it.
test('the General page saves the poll interval and shows it again', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'General' }).click()
  const dialog = page.getByRole('dialog', { name: 'General' })
  const poll = dialog.getByLabel('Poll every (seconds)')
  const before = await poll.inputValue()
  await poll.fill('3')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'General' }).click()
  await expect(poll).toHaveValue('3')
  await poll.fill(before)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
})

// W6b (D105, D106): the Tracker page shows the tracker in use with its own form; a token is
// never sent back, and saving with it left blank keeps the one in use, so the board still
// reads the tracker after.
test('the Tracker page shows the tracker in use and never its token', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Tracker' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tracker' })
  if (test.info().project.name === 'jira') {
    await expect(dialog.getByText('Jira', { exact: true })).toBeVisible()
    await expect(dialog.getByRole('group', { name: 'API token' })).toContainText(
      "Saved. The value can't be shown again.",
    )
    await expect(dialog.getByLabel('Project key')).toHaveValue(/\S/)
  } else {
    await expect(dialog.getByText('SQLite', { exact: true })).toBeVisible()
    await expect(dialog.getByLabel('Ref prefix')).toBeVisible()
  }
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await page.reload()
  await expect(page.getByRole('region', { name: /^Refining/ })).toBeVisible()
  await expect(page.getByText(/No agent starts yet/)).toHaveCount(0)
})

// D171: a tracker form that looks up its choices does it by itself once the fields it reads
// are filled and the person leaves one; a list that came back empty says so instead of
// opening on nothing. Jira's answer is stubbed, so this runs without a Jira.
test('the Tracker page looks up Jira by itself and says when nothing was found', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'switches a SQLite board to Jira')
  let asked = 0
  await page.route('**/tracker/choices', async (route) => {
    asked += 1
    await route.fulfill({
      json: {
        'issueTypes.items': [
          { value: '10004', label: 'Story (10004)' },
          { value: '10003', label: 'Task (10003)' },
        ],
        'issueTypes.task': [{ value: '10007', label: 'Subtask (10007)' }],
        dependencyLinkType: [{ value: '10000', label: 'Blocks (10000)' }],
        assignee: [],
        paragraphFields: [],
      },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Tracker' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tracker' })
  await dialog.getByLabel('Kind').click()
  await page.getByRole('option', { name: /^Jira/ }).click()
  const paragraphs = dialog.getByLabel('More text fields to read')
  await expect(paragraphs).toContainText('Fill in the fields above first')
  await expect(paragraphs).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Look up' })).toHaveCount(0)

  await dialog.getByLabel('Jira URL').fill('https://example.atlassian.net')
  await dialog.getByLabel('Email').fill('e2e@example.com')
  await dialog.getByLabel('API token').fill('token')
  await dialog.getByLabel('Project key').fill('KAN')
  await dialog.getByLabel('Project key').blur()

  const types = dialog.getByLabel('Issue types for items')
  await expect(types).toBeEnabled()
  await types.click()
  await expect(page.getByRole('option', { name: 'Task (10003)' })).toBeVisible()
  await page.keyboard.press('Escape')
  // One sub-task type is picked and kept out of sight (D152).
  await expect(dialog.getByLabel('Sub-task type for new tasks')).toHaveCount(0)
  await expect(paragraphs).toContainText('None found')
  await expect(paragraphs).toBeDisabled()
  await expect(dialog.getByLabel('Only items assigned to')).toBeDisabled()
  expect(asked).toBe(1)
  // Leaving a field with nothing changed asks no more.
  await dialog.getByLabel('Email').focus()
  await dialog.getByLabel('Email').blur()
  expect(asked).toBe(1)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
})

// W7 (D107, D110): the Agents page lists the agents rules pick from, each with its runner's own
// form. A claude agent added in auto keeps its permissions and never shows its token again;
// the fake one the board tests run on stays as it was.
test('the Agents page adds a claude agent in auto and never shows its token', async ({
  page,
  request,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Agents' }).click()
  const dialog = page.getByRole('dialog', { name: 'Agents' })
  await expect(dialog.getByRole('button', { name: 'fake', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Add agent' }).click()
  await dialog.getByLabel('Name', { exact: true }).fill('claude-auto')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  // A new agent starts from its plugin's defaults, like the built-in one.
  await expect(dialog.getByLabel('Permissions')).toContainText('Default mode')
  await expect(dialog.getByLabel('Allowed tools')).toHaveValue(/^Read\nEdit/)
  // Only the credential of the sign-in picked is asked for.
  await expect(dialog.getByLabel('OAuth token')).toHaveCount(0)
  await dialog.getByLabel('Permissions').click()
  await page.getByRole('option', { name: /^Auto/ }).click()
  await dialog.getByLabel('Sign-in').click()
  await page.getByRole('option', { name: 'A token from claude setup-token' }).click()
  await expect(dialog.getByLabel('API key')).toHaveCount(0)
  await dialog.getByLabel('OAuth token').fill('sk-ant-oat-e2e')
  // JSON is checked on leaving the field, and laid out once it parses.
  const settings = dialog.getByLabel('Settings', { exact: true })
  await settings.fill('{"permissions":{"deny":["Bash(rm:*)"],}}')
  await settings.blur()
  await expect(dialog.getByText(/in JSON at position/)).toBeVisible()
  await settings.fill('{"permissions":{"deny":["Bash(rm:*)"]}}')
  await settings.blur()
  await expect(dialog.getByText(/in JSON at position/)).toHaveCount(0)
  await expect(settings).toHaveValue(
    '{\n  "permissions": {\n    "deny": [\n      "Bash(rm:*)"\n    ]\n  }\n}',
  )
  // A secret of the agent's own, for an MCP server's ${GITHUB_TOKEN}.
  await dialog.getByRole('button', { name: 'Add variable' }).click()
  await dialog.getByRole('group', { name: 'New variable' }).getByLabel('Name').fill('GITHUB_TOKEN')
  await dialog.getByRole('group', { name: 'GITHUB_TOKEN' }).getByLabel('Value').fill('ghp-e2e')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved: the next Run uses it', { exact: true })).toBeVisible()
  // Saved, it closes like the other settings pages.
  await expect(dialog).toBeHidden()

  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Agents' }).click()
  await dialog.getByRole('button', { name: 'claude-auto' }).click()
  await expect(dialog.getByLabel('Permissions')).toContainText('Auto')
  // Saved, it shows as saved; Replace brings back an empty box, blank keeping the saved one.
  await expect(dialog.getByRole('group', { name: 'OAuth token' })).toContainText(
    "Saved. The value can't be shown again.",
  )
  await dialog.getByRole('button', { name: 'Replace OAuth token' }).click()
  const token = dialog.getByLabel('OAuth token')
  await expect(token).toHaveValue('')
  await expect(token).toHaveAttribute('placeholder', /left blank, the saved one stays/)
  const saved = dialog.getByRole('group', { name: 'GITHUB_TOKEN' })
  await expect(saved).toContainText("Saved. The value can't be shown again.")
  await expect(saved.getByRole('textbox')).toHaveCount(0)
  // D189: a duplicate keeps the form as it is and the secrets it cannot be shown.
  await dialog.getByRole('button', { name: 'Duplicate', exact: true }).click()
  const copying = page.getByRole('dialog', { name: 'Duplicate claude-auto' })
  await copying.getByLabel('Name').fill('claude-copy')
  await copying.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await expect(copying).toBeHidden()
  // Picked on being made, with the form it copied.
  await expect(dialog.getByRole('button', { name: 'Remove claude-copy' })).toBeVisible()
  await expect(dialog.getByLabel('Permissions')).toContainText('Auto')
  await expect(dialog.getByRole('group', { name: 'GITHUB_TOKEN' })).toContainText(
    "Saved. The value can't be shown again.",
  )
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved: the next Run uses it', { exact: true }).last()).toBeVisible()
  const copied = (await (await request.get('/api/agents')).json()) as {
    agents: { name: string; secretsSet: string[] }[]
  }
  const secretsOf = (name: string): string[] | undefined =>
    copied.agents.find((a) => a.name === name)?.secretsSet.sort()
  expect(secretsOf('claude-auto')).toHaveLength(2)
  expect(secretsOf('claude-copy')).toEqual(secretsOf('claude-auto'))
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Agents' }).click()
  await dialog.getByRole('button', { name: 'claude-copy', exact: true }).click()
  await dialog.getByRole('button', { name: 'Remove claude-copy' }).click()
  await dialog.getByRole('button', { name: 'claude-auto', exact: true }).click()
  // Taken off again, so the board tests keep running on the fake one alone.
  await dialog.getByRole('button', { name: 'Remove claude-auto' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved: the next Run uses it', { exact: true }).last()).toBeVisible()
  // The fake agent has no form; saving the page kept the options it was given.
  const { agents } = (await (await request.get('/api/agents')).json()) as {
    agents: { name: string; options: Record<string, unknown> }[]
  }
  expect(agents.map((a) => a.name)).not.toContain('claude-auto')
  expect(agents.find((a) => a.name === 'fake')?.options).toEqual({ seconds: 10 })
})

// D118: a plugin from a git repository is fetched on save, shows the commit it is on, and is
// fetched again on asking. A repository on this machine stands in for GitHub.
test('an agent plugin from a git repository is fetched, and updated on asking', async ({
  page,
  request,
}) => {
  const repo = mkdtempSync(join(tmpdir(), 'souzu-e2e-skills-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim()
  const skill = (text: string) => {
    mkdirSync(join(repo, 'skills', 'hello'), { recursive: true })
    writeFileSync(
      join(repo, 'skills', 'hello', 'SKILL.md'),
      `---\nname: hello\ndescription: Say hello.\n---\n${text}\n`,
    )
    git('add', '.')
    git('-c', 'user.email=e2e@souzu', '-c', 'user.name=e2e', 'commit', '-q', '-m', text)
    return git('rev-parse', 'HEAD').slice(0, 7)
  }
  git('init', '-q', '-b', 'main')
  const first = skill('v1')

  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Agents' }).click()
  const dialog = page.getByRole('dialog', { name: 'Agents' })
  await dialog.getByRole('button', { name: 'Add agent' }).click()
  await dialog.getByLabel('Name', { exact: true }).fill('claude-plugins')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  const source = `file://${repo}#main:skills/hello`
  await dialog.getByRole('button', { name: 'Add plugin' }).click()
  await dialog.getByRole('textbox', { name: 'Plugins, row 1' }).fill(source)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved: the next Run uses it', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Agents' }).click()
  await dialog.getByRole('button', { name: 'claude-plugins', exact: true }).click()
  // Each source on a row of its own, with the commit it is on and a button to fetch it again.
  await expect(dialog.getByText(new RegExp(`On ${first}, checked`))).toBeVisible()
  const next = skill('v2')
  await dialog.getByRole('button', { name: `Update ${source}` }).click()
  await expect(dialog.getByText(new RegExp(`On ${next}, checked`))).toBeVisible()

  await dialog.getByRole('button', { name: 'Remove claude-plugins' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved: the next Run uses it', { exact: true }).last()).toBeVisible()
  expect(await (await request.get('/api/agents')).text()).not.toContain('claude-plugins')
})

// D118: a marketplace pasted under Plugins opens into its plugins, and the ones ticked take
// its row; a source souzu cannot fetch is shown and cannot be ticked.
test('a marketplace under Plugins opens into the plugins it lists, to pick from', async ({
  page,
}) => {
  const market = mkdtempSync(join(tmpdir(), 'souzu-e2e-market-'))
  mkdirSync(join(market, '.claude-plugin'))
  writeFileSync(
    join(market, '.claude-plugin', 'marketplace.json'),
    JSON.stringify({
      name: 'e2e',
      plugins: [
        { name: 'alpha', source: './plugins/alpha', description: 'The first one.' },
        { name: 'beta', source: './plugins/beta' },
        { name: 'gamma', source: { source: 'npm', package: 'gamma' } },
      ],
    }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Agents' }).click()
  const dialog = page.getByRole('dialog', { name: 'Agents' })
  await dialog.getByRole('button', { name: 'Add agent' }).click()
  await dialog.getByLabel('Name', { exact: true }).fill('claude-market')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await dialog.getByRole('button', { name: 'Add plugin' }).click()
  await dialog.getByRole('textbox', { name: 'Plugins, row 1' }).fill(market)
  const picker = dialog.getByRole('group', { name: `Plugins of ${market}` })
  await expect(picker.getByText('The first one.')).toBeVisible()
  await expect(picker.getByRole('checkbox', { name: 'gamma' })).toBeDisabled()
  await picker.getByRole('checkbox', { name: 'alpha' }).check()
  await picker.getByRole('button', { name: 'Add 1 plugin' }).click()
  await expect(dialog.getByRole('textbox', { name: 'Plugins, row 1' })).toHaveValue(
    join(market, 'plugins', 'alpha'),
  )
  await expect(dialog.getByRole('textbox', { name: 'Plugins, row 2' })).toBeHidden()
  await dialog.getByRole('button', { name: 'Remove claude-market' }).click()
})

// D120: a repository added on the Repositories page is cloned on save, and shows the branch
// it is on; one git cannot reach is saved too, with what git said under it. A repository on
// this machine stands in for GitHub.
test('a repository added on the Repositories page is fetched on save, or says why not', async ({
  page,
  request,
}) => {
  const repo = mkdtempSync(join(tmpdir(), 'souzu-e2e-repo-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
  git('init', '-q', '-b', 'trunk')
  writeFileSync(join(repo, 'README.md'), 'hello\n')
  git('add', '.')
  git('-c', 'user.email=e2e@souzu', '-c', 'user.name=e2e', 'commit', '-q', '-m', 'v1')

  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Repositories' }).click()
  const dialog = page.getByRole('dialog', { name: 'Repositories' })
  await dialog.getByRole('button', { name: 'Add repository' }).click()
  // A row is named after its name, which the url fills in, so each is found as the last one.
  const row = dialog.getByRole('group').last()
  await row.getByLabel('URL').fill(`file://${repo}`)
  await expect(row.getByLabel('Name')).toHaveValue(basename(repo))
  // The rule is said at the field, not after Save (D177).
  await row.getByLabel('Name').fill('Web Site')
  await expect(row.getByText('Letters, digits, . - and _')).toBeVisible()
  await row.getByLabel('Name').fill('web')
  await dialog.getByRole('button', { name: 'Add repository' }).click()
  const gone = dialog.getByRole('group').last()
  await gone.getByLabel('URL').fill(`file://${repo}-missing`)
  await gone.getByLabel('Name').fill('WEB')
  await expect(gone.getByText('Another repository is named web')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await gone.getByLabel('Name').fill('gone')
  // Two keys of one name would be saved as one of them.
  const keys = dialog.getByRole('region', { name: 'SSH keys' })
  for (const _ of [1, 2]) {
    await dialog.getByRole('button', { name: 'Add SSH key' }).click()
    await keys.getByRole('group').last().getByLabel('Name').fill('deploy')
  }
  await expect(keys.getByText('Another key is named deploy').first()).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  for (const _ of [1, 2]) await keys.getByRole('button', { name: 'Remove deploy' }).last().click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved, but gone could not be fetched').first()).toBeVisible()
  await expect(dialog.getByRole('group', { name: 'web' })).toContainText('default branch trunk')
  await expect(dialog.getByRole('group', { name: 'gone' })).toContainText(
    /Could not fetch: .*does not appear to be a git repository/,
  )

  await dialog.getByRole('button', { name: 'Remove gone' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  const saved = (await (await request.get('/api/repos')).json()) as { repos: { name: string }[] }
  expect(saved.repos.map((r) => r.name)).toEqual(['web'])
  await request.put('/api/repos', { data: { version: 2, repos: {} } })
})

// D119: what the check finds wrong with an agent just saved is shown at once, the save kept
// and the page left open on it.
test('a save shows what is wrong with the agent it saved, and keeps it', async ({
  page,
  request,
}) => {
  const empty = mkdtempSync(join(tmpdir(), 'souzu-e2e-not-a-plugin-'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Agents' }).click()
  const dialog = page.getByRole('dialog', { name: 'Agents' })
  await dialog.getByRole('button', { name: 'Add agent' }).click()
  await dialog.getByLabel('Name', { exact: true }).fill('claude-broken')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await dialog.getByRole('button', { name: 'Add plugin' }).click()
  await dialog.getByRole('textbox', { name: 'Plugins, row 1' }).fill(empty)
  // An MCP server nothing answers at: its row says how it stood.
  await dialog.getByRole('button', { name: 'Add MCP server' }).click()
  const server = dialog.getByRole('group', { name: 'New MCP servers' })
  await server.getByLabel('Name').fill('nowhere')
  await dialog
    .getByRole('group', { name: 'nowhere' })
    .getByLabel('Settings')
    .fill('{"type":"http","url":"http://127.0.0.1:9/mcp"}')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText(/Saved, but claude-broken has the errors shown above/)).toBeVisible(
    { timeout: 60_000 },
  )
  await expect(dialog.getByText(/did not load: no Claude Code plugin there/)).toBeVisible()
  await expect(dialog.getByRole('group', { name: 'nowhere' })).toContainText(/failed|pending/)
  const { agents } = (await (await request.get('/api/agents')).json()) as {
    agents: { name: string }[]
  }
  expect(agents.map((a) => a.name)).toContain('claude-broken')

  await dialog.getByRole('button', { name: 'Remove claude-broken' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
})

// W9 (D109): a rule has no mode. One added from the Split template is saved as an ordinary
// rule with its prompt filled in. A rule built on this page running is the D195 test's.
test('a rule added from a template is saved with its prompt', async ({ page, request }) => {
  // KAN has no status to spare for a station of this test's own.
  test.skip(test.info().project.name === 'jira')
  test.setTimeout(120_000)
  const stamp = Date.now()
  const station = `Template Check ${stamp}`
  const id = `tpl-${stamp}`
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Workflow' }).click()
  const dialog = page.getByRole('dialog', { name: 'Workflow' })
  await dialog.getByRole('button', { name: 'Add a status' }).click()
  await dialog.getByRole('listitem', { name: 'New status' }).getByLabel('Name').fill(station)
  await dialog.getByRole('button', { name: 'Add a rule' }).click()
  await page.getByRole('menuitem', { name: /^Split/ }).click()
  const rule = dialog.getByRole('listitem', { name: 'New rule' })
  await expect(rule.getByLabel('Prompt')).toHaveValue(/^Your job: split the item/)
  await rule.getByLabel('Name').fill(id)
  const named = dialog.getByRole('listitem', { name: id })
  await named.getByLabel('Watches').click()
  await page.getByRole('option', { name: station }).click()
  await named.getByLabel(`${id} succeeded`).click()
  await page.getByRole('option', { name: 'Split Review' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  const { flow } = (await (await request.get('/api/boards/main/flow')).json()) as {
    flow: {
      rules: Record<string, unknown>[]
      workflow: { statuses: { id: string; name: string }[] }
    }
  }
  expect(flow.rules.find((r) => r['id'] === id)?.['prompt']).toMatch(/^Your job: split the item/)
})

// D195: a rule picks its own model and effort over its agent's, and its Runs get them.
test("a rule's model and effort reach its Runs over the agent's", async ({ page, request }) => {
  // KAN has no status to spare for a station of this test's own.
  test.skip(test.info().project.name === 'jira')
  test.setTimeout(120_000)
  const stamp = Date.now()
  const station = `Model Check ${stamp}`
  const id = `mdl-${stamp}`
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Workflow' }).click()
  const dialog = page.getByRole('dialog', { name: 'Workflow' })
  await dialog.getByRole('button', { name: 'Add a status' }).click()
  await dialog.getByRole('listitem', { name: 'New status' }).getByLabel('Name').fill(station)
  await dialog.getByRole('button', { name: 'Add a rule' }).click()
  await page.getByRole('menuitem', { name: /^Blank/ }).click()
  await dialog.getByRole('listitem', { name: 'New rule' }).getByLabel('Name').fill(id)
  const named = dialog.getByRole('listitem', { name: id })
  await named.getByLabel('Watches').click()
  await page.getByRole('option', { name: station }).click()
  await named.getByLabel(`${id} succeeded`).click()
  await page.getByRole('option', { name: 'Split Review' }).click()
  // Left as it is, the agent's; one not listed is typed in.
  await expect(named.getByLabel('Model')).toContainText("The agent's")
  await named.getByLabel('Model').click()
  await page.getByRole('option', { name: 'Custom…' }).click()
  // Key by key, as a person types: the box stays put while it is typed in.
  await named.getByLabel('Model, typed in').pressSequentially('fake-huge')
  await named.getByLabel('Effort').click()
  await page.getByRole('option', { name: 'high', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  const { flow } = (await (await request.get('/api/boards/main/flow')).json()) as {
    flow: {
      rules: Record<string, unknown>[]
      workflow: { statuses: { id: string; name: string }[] }
    }
  }
  expect(flow.rules.find((r) => r['id'] === id)).toMatchObject({
    model: 'fake-huge',
    effort: 'high',
  })
  const watch = flow.workflow.statuses.find((s) => s.name === station)?.id
  const created = await request.post('/api/boards/main/items', {
    data: { title: `e2e ${id}`, body: '' },
  })
  const { ref } = (await created.json()) as { ref: string }
  const moved = await request.post(`/api/boards/main/items/${ref}/transition`, {
    data: { from: 'to-do', to: watch },
  })
  expect(moved.ok()).toBe(true)
  await expect(
    page.getByRole('region', { name: /^Split Review/ }).getByRole('article', { name: `e2e ${id}` }),
  ).toBeVisible({ timeout: 60_000 })
  const detail = await (await request.get(`/api/boards/main/items/${ref}`)).text()
  expect(detail).toContain("Note: ran on the rule's model fake-huge and effort high")
})

// B1 (D155): a board added on the Boards page has cards of its own, switched to from the
// header. Taken off again at the end, so the other tests see one board.
test('a board added on the Boards page has its own cards, and the header switches to it', async ({
  page,
  request,
}) => {
  const name = `Second ${Date.now()}`
  const title = `e2e on the second board ${Date.now()}`
  await page.goto('/')
  await expect(page.getByRole('region', { name: /^To Do/ })).toBeVisible()
  // One board: nothing to switch between.
  await expect(page.getByRole('button', { name: 'Board', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Boards' }).click()
  const dialog = page.getByRole('dialog', { name: 'Boards' })
  await dialog.getByRole('button', { name: 'Add board' }).click()
  await dialog.getByRole('group', { name: 'Board 2' }).getByLabel('Name').fill(name)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  try {
    const switcher = page.getByRole('button', { name: 'Board', exact: true })
    await expect(switcher).toHaveText('Main')
    await switcher.click()
    await page.getByRole('menuitem', { name }).click()
    await expect(page).toHaveURL(/[?&]board=second-/)
    await expect(page.getByRole('button', { name: 'Board', exact: true })).toHaveText(name)

    // A board starts on the default flow, its own tracker and no cards.
    const toDo = page.getByRole('region', { name: /^To Do/ })
    await expect(toDo.getByRole('article')).toHaveCount(0)
    await page.getByRole('button', { name: 'New item' }).click()
    const create = page.getByRole('dialog', { name: 'New item' })
    await create.getByLabel('Title').fill(title)
    await create.getByRole('button', { name: 'Create' }).click()
    await expect(toDo.getByRole('article', { name: title })).toBeVisible()

    // Main's workflow has a Triage status this one lacks: taken alone, it is a column here.
    await expect(page.getByRole('region', { name: /^Triage/ })).toHaveCount(0)
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('menuitem', { name: 'Workflow' }).click()
    const workflow = page.getByRole('dialog', { name: 'Workflow' })
    await workflow.getByRole('button', { name: 'From another board' }).click()
    await workflow.getByRole('button', { name: 'Main' }).click()
    const parts = workflow.getByRole('group', { name: 'What to take from Main' })
    await expect(parts.getByRole('checkbox', { name: /^Add the status triage/ })).toBeChecked()
    for (const box of await parts.getByRole('checkbox').all()) await box.uncheck()
    await parts.getByRole('checkbox', { name: /^Add the status triage/ }).check()
    await workflow.getByRole('button', { name: 'Put in the form' }).click()
    await expect(workflow.getByText('Parts of Main are in the form')).toBeVisible()
    await workflow.getByRole('button', { name: 'Save' }).click()
    await expect(workflow).toBeHidden()
    await expect(page.getByRole('region', { name: /^Triage/ })).toBeVisible()

    await page.getByRole('button', { name: 'Board', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Main' }).click()
    await expect(page.getByRole('button', { name: 'Board', exact: true })).toHaveText('Main')
    await expect(page.getByRole('region', { name: /^To Do/ })).toBeVisible()
    await expect(page.getByRole('article', { name: title })).toHaveCount(0)
  } finally {
    const { version, boards } = (await (await request.get('/api/boards')).json()) as {
      version: number
      boards: { id: string; name: string }[]
    }
    const kept = await request.put('/api/boards', {
      data: { version, boards: boards.filter((b) => b.name !== name) },
    })
    expect(kept.ok(), await kept.text()).toBe(true)
  }
})

// D178: a removed board's cards and settings stay in the store under its id, so a board added
// later with the same name gets an id of its own instead of waking up on them.
test("a board added with a removed one's name does not take its id", async ({ request }) => {
  test.skip(test.info().project.name !== 'sqlite', 'board ids are the same on every tracker')
  const name = `Gone ${Date.now()}`
  type List = { version: number; boards: { id: string; name: string }[] }
  const list = async (): Promise<List> => (await (await request.get('/api/boards')).json()) as List
  const put = async (boards: List['boards'] | { name: string }[], version: number) => {
    const res = await request.put('/api/boards', { data: { version, boards } })
    expect(res.ok(), await res.text()).toBe(true)
  }
  let now = await list()
  await put([...now.boards, { name }], now.version)
  now = await list()
  const first = now.boards.find((b) => b.name === name)!.id
  await put(
    now.boards.filter((b) => b.name !== name),
    now.version,
  )
  now = await list()
  await put([...now.boards, { name }], now.version)
  now = await list()
  const again = now.boards.find((b) => b.name === name)!.id
  expect(again).not.toBe(first)
  await put(
    now.boards.filter((b) => b.name !== name),
    now.version,
  )
})

// A station or task step keyed to a status the tracker lacks shows as an empty select, so the
// board's "not matched" banner led to a page with nothing marked. The field now says so, and
// the page opens on the first one.
test('the workflow page marks a status the tracker does not have, and opens on it', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'stubs tracker statuses onto SQLite')
  await page.route('**/api/boards/*/flow', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const res = await route.fetch()
    const body = (await res.json()) as {
      flow: { workflow: { statuses: { id: string; key?: string }[]; taskStatuses?: object } }
      trackerStatuses: unknown
    }
    const statuses = body.flow.workflow.statuses
    for (const s of statuses) s.key = s.id
    statuses.at(-1)!.key = 'gone-station'
    const steps = ['to-do', 'in-progress', 'in-review', 'manual', 'done']
    body.flow.workflow.taskStatuses = {
      ...Object.fromEntries(steps.map((t) => [t, t])),
      manual: 'gone-step',
    }
    body.trackerStatuses = {
      item: statuses.slice(0, -1).map((s) => ({ key: s.id, name: s.id })),
      task: steps.filter((t) => t !== 'manual').map((t) => ({ key: t, name: t })),
    }
    await route.fulfill({ response: res, json: body })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Workflow' }).click()
  const dialog = page.getByRole('dialog', { name: 'Workflow' })
  const station = dialog.getByText('gone-station is not a status in the tracker: pick one')
  await expect(station).toBeInViewport()
  await expect(dialog.getByText('gone-step is not a status in the tracker: pick one')).toBeVisible()
  await expect(dialog.getByText(/is not a status in the tracker/)).toHaveCount(2)
  // By name, or beside the one before it: a draft, saved only by the person.
  await dialog.getByRole('button', { name: 'Match the rest for me' }).click()
  await expect(dialog.getByText(/is not a status in the tracker/)).toHaveCount(0)
  await expect(page.getByText(/^Once saved, agents start on the cards in/).first()).toBeVisible()
})

// D157: souzu start --host is opened from another machine over plain http, where browsers leave
// out the clipboard and crypto.randomUUID.
test('over plain http a phase type is still added, and a copy says why it did not', async ({
  page,
  request,
}) => {
  test.skip(test.info().project.name !== 'sqlite', 'the page is the same on every tracker')
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    Object.defineProperty(crypto, 'randomUUID', { value: undefined })
  })
  const board = await addBoard(request, 'Plain http')
  try {
    const title = 'Has code'
    await request.post(`/api/boards/${board}/items`, {
      data: { title, body: '```sh\npnpm dev\n```' },
    })
    await page.goto(`/?board=${board}`)
    await page.getByRole('button', { name: title, exact: true }).click()
    const card = page.getByRole('dialog')
    await card.locator('.code-block').hover()
    await card.getByRole('button', { name: 'Copy', exact: true }).click()
    await expect(card.getByRole('button', { name: 'Select it to copy' })).toBeVisible()

    await page.goto(`/?board=${board}&view=roadmap`)
    await page.getByRole('button', { name: 'Roadmap settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Roadmap settings' })
    await settings.getByRole('button', { name: 'Add a phase type' }).click()
    await expect(settings.getByRole('textbox', { name: 'Phase type name' })).toBeVisible()
  } finally {
    await removeBoard(request, board)
  }
})
