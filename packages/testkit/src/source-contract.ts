import type { SourcePort } from '@souzu/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// What a source suite needs besides the source: a way to make issues the way a person would
// over there, and to close one behind souzu's back. The source's own options must take every
// open issue (no assignee), and the place may already hold other issues.
export interface SourceFixture {
  source: SourcePort
  // Opens an issue as someone would, with comments after it in order; answers its key.
  open(title: string, body: string, comments?: string[]): Promise<string>
  closeElsewhere(key: string): Promise<void>
  teardown?: () => Promise<void>
}

// What the list shows catches up within this long (GitHub's took about 5 seconds, 2026-12-05).
const LIST_LAG_MS = 20_000

// Asks again until it holds or the list has had its time to catch up.
async function eventually(check: () => Promise<boolean>): Promise<boolean> {
  const until = Date.now() + LIST_LAG_MS
  for (;;) {
    if (await check()) return true
    if (Date.now() > until) return false
    await new Promise((r) => setTimeout(r, 1000))
  }
}

// Every source plugin runs this suite (D154).
export function describeSourceContract(name: string, setup: () => Promise<SourceFixture>): void {
  // A hosted source takes a few round trips per test.
  describe(`SourcePort contract: ${name}`, { timeout: 60_000 }, () => {
    let f: SourceFixture
    const made: string[] = []
    const open = async (title: string, body: string, comments?: string[]) => {
      const key = await f.open(title, body, comments)
      made.push(key)
      return key
    }

    beforeAll(async () => {
      f = await setup()
    })
    afterAll(async () => {
      // Left open, a run's issues would pile up in the list of every run after it.
      for (const key of made) await f.source.close(key).catch(() => {})
      await f.teardown?.()
    }, 120_000)

    it('lists an open issue with what people know it by, and reads it back the same', async () => {
      const key = await open('Contract: listed', 'Some **body**.')
      await eventually(async () => (await f.source.list()).some((i) => i.key === key))
      const listed = (await f.source.list()).find((i) => i.key === key)
      expect(listed).toMatchObject({
        key,
        title: 'Contract: listed',
        body: 'Some **body**.',
        closed: false,
      })
      expect(listed?.name).not.toBe('')
      expect(listed?.url).toMatch(/^https?:\/\//)
      expect((await f.source.get(key))?.issue).toEqual(listed)
    })

    it('reads the comments under an issue, oldest first', async () => {
      const key = await open('Contract: comments', '', ['first', 'second'])
      const found = await f.source.get(key)
      expect(found?.comments.map((c) => c.body)).toEqual(['first', 'second'])
      expect(found?.comments.every((c) => c.author !== '' && c.createdAt !== '')).toBe(true)
      expect(found?.issue.body).toBe('')
    })

    it('adds a comment that reads back last', async () => {
      const key = await open('Contract: comment', 'b', ['before'])
      await f.source.comment(key, 'Done in souzu.\n\n**execute**: built it.')
      expect((await f.source.get(key))?.comments.map((c) => c.body)).toEqual([
        'before',
        'Done in souzu.\n\n**execute**: built it.',
      ])
    })

    it('closes and reopens, and a closed issue leaves the list', async () => {
      const key = await open('Contract: close', 'b')
      await f.source.close(key)
      expect((await f.source.get(key))?.issue.closed).toBe(true)
      expect(
        await eventually(async () => !(await f.source.list()).some((i) => i.key === key)),
      ).toBe(true)
      await f.source.reopen(key)
      expect((await f.source.get(key))?.issue.closed).toBe(false)
      expect(await eventually(async () => (await f.source.list()).some((i) => i.key === key))).toBe(
        true,
      )
    })

    it('sees an issue closed over there', async () => {
      const key = await open('Contract: closed elsewhere', 'b')
      await f.closeElsewhere(key)
      expect((await f.source.get(key))?.issue.closed).toBe(true)
    })

    // What a card changes on its issue (D233), each skipped by a source that cannot.
    it('takes a new title and leaves the rest', async (ctx) => {
      if (f.source.retitle === undefined) return ctx.skip()
      const key = await open('Contract: old name', 'b')
      await f.source.retitle(key, 'Contract: new name')
      expect((await f.source.get(key))?.issue).toMatchObject({
        title: 'Contract: new name',
        body: 'b',
        closed: false,
      })
    })

    it('assigns someone it can be assigned to, and then nobody', async (ctx) => {
      const { source } = f
      const who = (await source.people?.())?.[0]?.id
      if (source.assign === undefined || who === undefined) return ctx.skip()
      const key = await open('Contract: assigned', 'b')
      expect(await source.assign(key, [who])).toEqual([who])
      expect((await source.get(key))?.issue.assignees).toEqual([who])
      expect(await source.assign(key, [])).toEqual([])
      expect((await source.get(key))?.issue.assignees).toEqual([])
    })

    it('is due on the day set, until on none', async (ctx) => {
      const { source } = f
      if (source.setDueDate === undefined) return ctx.skip()
      const key = await open('Contract: due', 'b')
      expect((await source.get(key))?.issue.dueDate).toBeUndefined()
      await source.setDueDate(key, '2027-01-15')
      expect((await source.get(key))?.issue.dueDate).toBe('2027-01-15')
      await source.setDueDate(key, undefined)
      expect((await source.get(key))?.issue.dueDate).toBeUndefined()
    })

    // Where issues nest, as GitHub's sub-issues (D207); a source whose issues do not skips it.
    it('opens an issue to nest others under, moves one between two and takes it out', async (ctx) => {
      const { source } = f
      if (source.createIssue === undefined || source.setParent === undefined) return ctx.skip()
      const child = await open('Contract: nested', 'b')
      const first = (await source.createIssue('Contract: parent one')).key
      made.push(first)
      const second = (await source.createIssue('Contract: parent two')).key
      made.push(second)
      const parentOf = async () => (await source.get(child))?.issue.parent
      await source.setParent(child, first)
      expect(await parentOf()).toBe(first)
      expect(
        await eventually(async () =>
          (await source.list()).some((i) => i.key === first && i.nests === true),
        ),
      ).toBe(true)
      await source.setParent(child, second)
      expect(await parentOf()).toBe(second)
      await source.retitle?.(second, 'Contract: parent renamed')
      expect((await source.get(second))?.issue.title).toBe('Contract: parent renamed')
      await source.setParent(child, undefined)
      expect(await parentOf()).toBeUndefined()
    })

    it('answers undefined for an issue that does not exist', async () => {
      const key = await open('Contract: missing', 'b')
      const missing = key.replace(/\d+$/, (n) => String(Number(n) + 100_000))
      expect(await f.source.get(missing)).toBeUndefined()
    })
  })
}
