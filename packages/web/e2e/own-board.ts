import { expect, type APIRequestContext } from '@playwright/test'

type Boards = { version?: number; boards: { id?: string; name: string }[] }

// The boards are one document that specs running side by side all write: on a conflict, read it
// again and make the same change to what it holds now.
async function change(
  request: APIRequestContext,
  to: (boards: Boards['boards']) => Boards['boards'],
): Promise<Boards['boards']> {
  await expect(async () => {
    const { version, boards } = (await (await request.get('/api/boards')).json()) as Boards
    const res = await request.put('/api/boards', { data: { version, boards: to(boards) } })
    expect(res.ok(), await res.text()).toBe(true)
  }).toPass({ timeout: 10_000 })
  return ((await (await request.get('/api/boards')).json()) as Boards).boards
}

// A board only this test uses, by its id; remove it once the test is over. A new board gets its
// id from its name; one a removed board had is never given again.
export async function addBoard(request: APIRequestContext, called: string): Promise<string> {
  const name = `${called} ${Date.now()}`
  const boards = await change(request, (now) => [...now, { name }])
  const id = boards.find((b) => b.name === name)?.id ?? ''
  expect(id).not.toBe('')
  return id
}
// Only this one: another spec may have added its own meanwhile.
export async function removeBoard(request: APIRequestContext, id: string): Promise<void> {
  await change(request, (now) => now.filter((b) => b.id !== id))
}
