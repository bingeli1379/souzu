import { createSqliteStore, migrate, openDatabase, STORE_MIGRATIONS } from '@souzu/sqlite'
import { spawn } from 'node:child_process'
import { hostname } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { endOrphans } from './orphans'

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// A stand-in for an agent: its own process group, as the runners start the CLI.
const agent = (): number => {
  const proc = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
  proc.unref()
  if (proc.pid === undefined) throw new Error('sleep did not start')
  return proc.pid
}

const setup = (now: () => Date) => {
  const db = openDatabase(':memory:')
  migrate(db, STORE_MIGRATIONS)
  const store = createSqliteStore(db, { now })
  const run = (target: string) =>
    store.createRun({
      target,
      item: target,
      rule: 'execute',
      agent: 'claude',
      attempt: 1,
      from: 'in-progress',
      workspace: '/w',
      leaseSeconds: 120,
    })
  return { store, run }
}

describe('agents a dead engine left running (D137)', () => {
  afterEach(() => vi.unstubAllEnvs())

  // macOS writes the start time in the machine's language, 四 12月/31, which is no date to read.
  it('finds it on a machine set to Chinese', async () => {
    vi.stubEnv('LC_ALL', 'zh_TW.UTF-8')
    const { store, run } = setup(() => new Date())
    const left = await run('T-1')
    const pid = agent()
    try {
      await store.recordProcess(left.id, hostname(), pid)
      const clock = { now: () => new Date(Date.now() + 60_000) }
      expect((await endOrphans(store, clock)).map((r) => r.target)).toEqual(['T-1'])
      await sleep(200)
    } finally {
      if (alive(pid)) process.kill(-pid, 'SIGKILL')
    }
  })

  it('ends the one on this machine that started with its Run, and nothing else', async () => {
    const pids: number[] = []
    try {
      const { store, run } = setup(() => new Date())
      const left = await run('T-1')
      pids.push(agent())
      await store.recordProcess(left.id, hostname(), pids[0] ?? 0)
      const elsewhere = await run('T-2')
      pids.push(agent())
      await store.recordProcess(elsewhere.id, 'another-machine', pids[1] ?? 0)
      // A Run that started long after the process: the pid went to someone else since.
      const later = setup(() => new Date(Date.now() + 10 * 60_000))
      const reused = await later.run('T-3')
      pids.push(agent())
      await later.store.recordProcess(reused.id, hostname(), pids[2] ?? 0)
      await sleep(200)

      const clock = { now: () => new Date(Date.now() + 10 * 60_000) }
      expect((await endOrphans(store, clock)).map((r) => r.target)).toEqual(['T-1'])
      expect(await endOrphans(later.store, clock)).toEqual([])
      await sleep(200)
      expect(pids.map(alive)).toEqual([false, true, true])
    } finally {
      for (const pid of pids) if (alive(pid)) process.kill(-pid, 'SIGKILL')
    }
  })
})
