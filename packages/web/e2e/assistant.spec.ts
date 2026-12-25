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
