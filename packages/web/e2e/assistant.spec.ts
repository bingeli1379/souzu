import { expect, test } from '@playwright/test'

// D205: the assistant, held by the fake runner, reads the board through the user MCP as the
// person and answers in the chat at the bottom right, which can fill the window.
test('the assistant answers from the board, and the chat fills the window and starts over', async ({
  page,
}) => {
  await page.goto('/')
  // An admin picks who holds it; the fake runner is the one agent here.
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('menuitem', { name: 'Assistant' }).click()
  const settings = page.getByRole('dialog', { name: 'Assistant' })
  await expect(settings.getByRole('combobox')).toHaveText('fake')
  await expect(settings.getByRole('textbox')).toHaveValue(/You are the assistant on a Souzu board/)
  await settings.getByRole('button', { name: 'Save' }).click()
  await expect(settings).toBeHidden()

  await page.getByRole('button', { name: 'Open the assistant' }).click()
  const chat = page.getByRole('dialog', { name: 'Assistant' })
  await chat.getByRole('textbox', { name: 'Message' }).fill('How many items are there?')
  await chat.getByRole('textbox', { name: 'Message' }).press('Enter')
  await expect(chat.getByText('How many items are there?')).toBeVisible()
  // What it called on the way, and the count it read off it: other spec files add cards
  // meanwhile, so not a number fixed here.
  await expect(chat.getByText('list_board')).toBeVisible({ timeout: 15_000 })
  const answer = chat.getByText(/^\d+ items are on the board\.$/)
  await expect(answer).toBeVisible()

  await chat.getByRole('button', { name: 'Fill the window' }).click()
  const box = await chat.boundingBox()
  expect(box?.width).toBe(page.viewportSize()?.width)
  await chat.getByRole('button', { name: 'Shrink' }).click()
  expect((await chat.boundingBox())?.width).toBeLessThan(page.viewportSize()?.width ?? 0)

  // Kept by the engine: a reload shows the same conversation.
  await page.reload()
  await page.getByRole('button', { name: 'Open the assistant' }).click()
  await expect(answer).toBeVisible()
  await chat.getByRole('button', { name: 'New chat' }).click()
  await expect(chat.getByText('How many items are there?')).toHaveCount(0)
})

// D213: after a page is read, a change waits for the person, who sees what it would do and
// confirms or declines it in the chat.
test('a change after the web waits in the chat until the person confirms it', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open the assistant' }).click()
  const chat = page.getByRole('dialog', { name: 'Assistant' })
  const say = async (message: string) => {
    await chat.getByRole('textbox', { name: 'Message' }).fill(message)
    await chat.getByRole('textbox', { name: 'Message' }).press('Enter')
  }

  await say('web new sprint Declined sprint')
  const declined = chat.getByLabel('Confirm create_sprint').last()
  await expect(declined).toContainText('"name": "Declined sprint"', { timeout: 15_000 })
  await declined.getByRole('button', { name: 'Decline' }).click()
  await expect(declined.getByText('Declined', { exact: true })).toBeVisible()
  await expect(chat.getByText(/^I could not: the person declined this/)).toBeVisible()

  await say('web new sprint Confirmed sprint')
  const confirmed = chat.getByLabel('Confirm create_sprint').last()
  await expect(confirmed).toContainText('"name": "Confirmed sprint"', { timeout: 15_000 })
  await confirmed.getByRole('button', { name: 'Confirm' }).click()
  await expect(confirmed.getByText('Confirmed', { exact: true })).toBeVisible()
  // Past the person, the call reaches the board, which here keeps a backlog only.
  await expect(chat.getByText(/^I could not: this board runs no sprints/)).toBeVisible()
  await chat.getByRole('button', { name: 'New chat' }).click()
})

// A page opened while an answer is on its way has no stream of it: it reads the conversation
// again until the answer is there.
test('a second page follows an answer begun in the first', async ({ page, context }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open the assistant' }).click()
  const first = page.getByRole('dialog', { name: 'Assistant' })
  await first.getByRole('textbox', { name: 'Message' }).fill('web new sprint From afar')
  await first.getByRole('textbox', { name: 'Message' }).press('Enter')
  await expect(first.getByLabel('Confirm create_sprint')).toBeVisible({ timeout: 15_000 })

  const other = await context.newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Open the assistant' }).click()
  const second = other.getByRole('dialog', { name: 'Assistant' })
  const ask = second.getByLabel('Confirm create_sprint')
  await ask.getByRole('button', { name: 'Decline' }).click()
  await expect(ask.getByText('Declined', { exact: true })).toBeVisible()
  await expect(second.getByText(/^I could not: the person declined this/)).toBeVisible()
  await second.getByRole('textbox', { name: 'Message' }).fill('And now?')
  await expect(second.getByRole('button', { name: 'Send' })).toBeEnabled()
  await second.getByRole('button', { name: 'New chat' }).click()
})
