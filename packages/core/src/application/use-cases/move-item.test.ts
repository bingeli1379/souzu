import { describe, expect, it } from 'vite-plus/test'
import type { Workflow } from '../../domain/workflow'
import type { Rule } from '../../domain/rule'
import type { Run } from '../../domain/run'
import { storeStub } from '../../testing/store-stub'
import { trackerStub } from '../../testing/tracker-stub'
import type { TrackerPort } from '../ports/tracker'
import { StatusConflict } from '../status-conflict'
import { moveItem } from './move-item'
import { answerItem } from './answer-item'
import { correctStatusTimes } from './correct-status-times'
import type { Comment } from '../../domain/comment'
import type { StatusChange } from '../../domain/status-history'
import { withStatusHistory } from '../status-history'

const recording = (): { tracker: TrackerPort; moves: string[][] } => {
  const moves: string[][] = []
  const tracker = trackerStub({
    addComment: (c) => (
      moves.push([c.target, c.kind, c.body]),
      Promise.resolve({ ...c, id: '1', createdAt: '' })
    ),
    transition: (ref, from, to) => {
      moves.push([ref, from, to])
      return Promise.resolve({
        ref,
        kind: 'item',
        title: 't',
        body: '',
        status: to,
        labels: [],
        version: '2',
      })
    },
  })
  return { tracker, moves }
}

const workflowOf = (ids: string[]): Workflow => ({
  statuses: ids.map((id) => ({ id, name: id.toUpperCase(), colour: 'red' as const, outcomes: [] })),
  roles: { entry: 'refining', failure: 'done' },
})
const plain = (tracker: TrackerPort) => ({
  tracker,
  store: storeStub({ statusHistory: async () => ({}) }),
  clock: { now: () => new Date() },
})
const board = workflowOf(['refining', 'ready-to-split', 'done'])

describe('moveItem', () => {
  it('transitions from the status the person saw to the one they picked', async () => {
    const { tracker, moves } = recording()
    const item = await moveItem(plain(tracker), board, { ref: 'X-1', from: 'refining', to: 'done' })
    // A person's move leaves a line saying so (D74).
    expect(moves).toEqual([
      ['X-1', 'refining', 'done'],
      ['X-1', 'system', 'Moved **REFINING** → **DONE**.'],
    ])
    expect(item.status).toBe('done')
  })

  it('rejects a status the board does not show without touching the tracker', async () => {
    const { tracker, moves } = recording()
    await expect(
      moveItem(plain(tracker), board, { ref: 'X-1', from: 'refining', to: 'blocked' }),
    ).rejects.toThrow('status "blocked" is not on the board')
    expect(moves).toEqual([])
  })

  it('rejects a from status the board does not show, e.g. a typo from an AI client', async () => {
    const { tracker, moves } = recording()
    await expect(
      moveItem(plain(tracker), board, { ref: 'X-1', from: 'refinig', to: 'done' }),
    ).rejects.toThrow('status "refinig" is not on the board')
    expect(moves).toEqual([])
  })

  it('rejects a move to the status it is already in', async () => {
    const { tracker, moves } = recording()
    await expect(
      moveItem(plain(tracker), board, { ref: 'X-1', from: 'done', to: 'done' }),
    ).rejects.toThrow('X-1 is already in done')
    expect(moves).toEqual([])
  })
})

describe('answerItem', () => {
  const item = {
    ref: 'X-1',
    kind: 'item' as const,
    title: 't',
    body: '',
    status: 'needs-answers',
    labels: [],
    version: '1',
  }
  const setup = (runs: Partial<Run>[]) => {
    const log: string[] = []
    const tracker = trackerStub({
      get: () => Promise.resolve(item),
      addComment: (c) => (
        log.push(`comment ${c.author} ${c.body}`),
        Promise.resolve({ ...c, id: '1', createdAt: '' })
      ),
      transition: (ref, from, to) => (
        log.push(`move ${from}>${to}`),
        Promise.resolve({ ...item, status: to })
      ),
    })
    const store = storeStub({ runsFor: () => Promise.resolve(runs as Run[]) })
    return { tracker, store, log }
  }
  const flow = {
    workflow: workflowOf(['to-split', 'needs-answers', 'done']),
    // Watching a status renamed since its Run started from ready-to-split.
    rules: [{ id: 'split', watch: 'to-split' } as Rule],
  }

  it('leaves the answer, then sends the item to the status the rule that asked watches now', async () => {
    const { tracker, store, log } = setup([
      { rule: 'split', from: 'ready-to-split', to: 'needs-answers', outcome: 'needs_input' },
    ])
    const moved = await answerItem(tracker, store, flow, {
      ref: 'X-1',
      from: 'needs-answers',
      answer: 'Use the blue one.',
    })
    expect(moved.status).toBe('to-split')
    expect(log.slice(0, 2)).toEqual([
      'comment human Use the blue one.',
      'move needs-answers>to-split',
    ])
  })

  it('answers a Run that failed or left manual work just the same (D124)', async () => {
    for (const outcome of ['failed', 'max_attempts', 'blocked_manual'] as const) {
      const { tracker, store } = setup([
        { rule: 'split', from: 'ready-to-split', to: 'needs-answers', outcome },
      ])
      const moved = await answerItem(tracker, store, flow, {
        ref: 'X-1',
        from: 'needs-answers',
        answer: 'Try the other branch.',
      })
      expect(moved.status).toBe('to-split')
    }
  })

  it('refuses an item no Run left waiting, a blank answer, and a stale status', async () => {
    // Moved elsewhere, or moved here by a Run that finished its work: nothing waits on an answer.
    for (const run of [
      { rule: 'split', from: 'ready-to-split', to: 'done', outcome: 'needs_input' as const },
      { rule: 'split', from: 'ready-to-split', to: 'needs-answers', outcome: 'succeeded' as const },
    ]) {
      const moved = setup([run])
      await expect(
        answerItem(moved.tracker, moved.store, flow, {
          ref: 'X-1',
          from: 'needs-answers',
          answer: 'a',
        }),
      ).rejects.toThrow('no Run left X-1 waiting on a person')
      expect(moved.log).toEqual([])
    }
    const asked = setup([
      { rule: 'split', from: 'ready-to-split', to: 'needs-answers', outcome: 'needs_input' },
    ])
    await expect(
      answerItem(asked.tracker, asked.store, flow, {
        ref: 'X-1',
        from: 'needs-answers',
        answer: ' ',
      }),
    ).rejects.toThrow('the answer is empty')
    await expect(
      answerItem(asked.tracker, asked.store, flow, { ref: 'X-1', from: 'done', answer: 'a' }),
    ).rejects.toThrow(StatusConflict)
  })
})

const at = (seconds: number): string =>
  new Date(Date.UTC(2026, 11, 28, 4, 0, seconds)).toISOString()

// An item in refining since second 0, on a tracker and store that keep what is written.
function kept(runs: Run[] = []) {
  let now = 0
  let history: StatusChange[] = [{ status: 'refining', at: at(0) }]
  let comments: Comment[] = []
  const clock = { now: () => new Date(at(now)) }
  const store = storeStub({
    statusHistory: async () => ({ 'X-1': [...history] }),
    addStatusChange: async (_ref, change) => void history.push(change),
    setStatusHistory: async (_ref, changes) => void (history = [...changes]),
    runsFor: async () => runs,
    liveRuns: async () => runs.filter((r) => r.state === 'running'),
  })
  const item = (status: string) => ({
    ref: 'X-1',
    kind: 'item' as const,
    title: 't',
    body: '',
    status,
    labels: [],
    version: '1',
  })
  const tracker = withStatusHistory(
    trackerStub({
      get: async () => item(history.at(-1)!.status),
      transition: async (_ref, _from, to) => item(to),
      comments: async () => [...comments],
      addComment: async (c) => {
        const made = { ...c, id: String(comments.length + 1), createdAt: at(now) } as Comment
        comments.push(made)
        return made
      },
      deleteComment: async (_ref, id) => void (comments = comments.filter((c) => c.id !== id)),
    }),
    store,
    clock,
  )
  const deps = { tracker, store, clock }
  return {
    deps,
    move: async (second: number, from: string, to: string) => {
      now = second
      await moveItem(deps, board, { ref: 'X-1', from, to })
    },
    wait: (second: number) => (now = second),
    history: () => history.map((h) => [h.status, h.at]),
    lines: () => comments.map((c) => c.body),
  }
}

describe('a move taken back (D222)', () => {
  it('within a minute leaves no trace, and the time goes on from before it', async () => {
    const { move, history, lines } = kept()
    await move(100, 'refining', 'done')
    await move(160, 'done', 'refining')
    expect(history()).toEqual([['refining', at(0)]])
    expect(lines()).toEqual([])
  })

  it('later than that, or on to a third status, is a move like any other', async () => {
    const late = kept()
    await late.move(100, 'refining', 'done')
    await late.move(161, 'done', 'refining')
    expect(late.history().map(([s]) => s)).toEqual(['refining', 'done', 'refining'])
    expect(late.lines()).toHaveLength(2)

    const on = kept()
    await on.move(100, 'refining', 'done')
    await on.move(110, 'done', 'ready-to-split')
    expect(on.lines()).toHaveLength(2)
  })

  it('is kept when an agent worked on the item meanwhile, or the engine made the first move', async () => {
    const run = { target: 'X-1', item: 'X-1', state: 'finished', startedAt: at(105) } as Run
    const worked = kept([run])
    await worked.move(100, 'refining', 'done')
    await worked.move(120, 'done', 'refining')
    expect(worked.lines()).toHaveLength(2)

    const engine = kept()
    engine.wait(100)
    await engine.deps.tracker.transition('X-1', 'refining', 'done')
    await engine.deps.tracker.addComment({
      target: 'X-1',
      author: 'engine',
      kind: 'system',
      body: 'Moved **REFINING** → **DONE**.',
    })
    await engine.move(120, 'done', 'refining')
    expect(engine.history().map(([s]) => s)).toEqual(['refining', 'done', 'refining'])
    expect(engine.lines()).toHaveLength(2)
  })
})

describe('correcting when an item entered a status (D223)', () => {
  it('changes the times named and leaves a line, the rest as it was', async () => {
    const { deps, move, history, lines } = kept()
    await move(100, 'refining', 'done')
    await correctStatusTimes(deps, board, 'X-1', [
      { status: 'refining', was: at(0), at: '2026-12-25T09:00:00+08:00' },
      { status: 'done', was: at(100), at: at(50) },
    ])
    expect(history()).toEqual([
      ['refining', '2026-12-25T01:00:00.000Z'],
      ['done', at(50)],
    ])
    expect(lines().at(-1)).toBe('Corrected when it entered **REFINING**, **DONE**.')
  })

  it('refuses a time past its neighbour or now, one it cannot read, and an entry not there', async () => {
    const { deps, move, history } = kept()
    await move(100, 'refining', 'done')
    const was = history()
    const edit = (status: string, from: string, to: string) =>
      correctStatusTimes(deps, board, 'X-1', [{ status, was: from, at: to }])
    await expect(edit('done', at(100), '2026-12-20T00:00:00Z')).rejects.toThrow('came first')
    await expect(edit('done', at(100), at(101))).rejects.toThrow('in the future')
    await expect(edit('done', at(100), 'friday')).rejects.toThrow('is not a time')
    await expect(edit('done', at(99), at(98))).rejects.toThrow('read it again')
    await expect(correctStatusTimes(deps, board, 'X-1', [])).rejects.toThrow('at least one')
    expect(history()).toEqual(was)
  })
})
