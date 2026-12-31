import { createSqliteStore, migrate, openDatabase, STORE_MIGRATIONS } from '@souzu/sqlite'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { startEngine, takePort } from './start'

const clock = { now: () => new Date() }

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// A port something else listens on.
async function taken() {
  const other = createServer()
  other.listen(0, '127.0.0.1')
  await once(other, 'listening')
  return { other, port: (other.address() as AddressInfo).port }
}

describe('starting the engine', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('leaves the agents of the engine already on its port alone', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'souzu-start-'))
    const { other, port } = await taken()
    vi.stubEnv('SOUZU_DATA_DIR', dataDir)
    vi.stubEnv('SOUZU_PORT', String(port))
    const db = openDatabase(join(dataDir, 'store.db'))
    migrate(db, STORE_MIGRATIONS)
    const store = createSqliteStore(db, clock)
    const agent = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
    const run = await store.createRun({
      target: 'T-1',
      item: 'T-1',
      rule: 'execute',
      agent: 'claude',
      attempt: 1,
      from: 'in-progress',
      workspace: '/w',
      leaseSeconds: 120,
    })
    await store.recordProcess(run.id, hostname(), agent.pid as number)
    try {
      await expect(startEngine(undefined, clock)).rejects.toThrow('is taken by another program')
      await sleep(200)
      expect(alive(agent.pid as number)).toBe(true)
    } finally {
      agent.kill('SIGKILL')
      other.close()
    }
  }, 30_000)

  it('leaves the engine on its data dir alone when told another port', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'souzu-start-'))
    const { other, port } = await taken()
    other.close()
    vi.stubEnv('SOUZU_DATA_DIR', dataDir)
    vi.stubEnv('SOUZU_PORT', String(port))
    const db = openDatabase(join(dataDir, 'store.db'))
    migrate(db, STORE_MIGRATIONS)
    const store = createSqliteStore(db, clock)
    const agent = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
    const engine = spawn('sleep', ['60'], { stdio: 'ignore' })
    const run = await store.createRun({
      target: 'T-1',
      item: 'T-1',
      rule: 'execute',
      agent: 'claude',
      attempt: 1,
      from: 'in-progress',
      workspace: '/w',
      leaseSeconds: 120,
    })
    await store.recordProcess(run.id, hostname(), agent.pid as number)
    writeFileSync(join(dataDir, 'souzu.pid'), `${engine.pid}\n`)
    try {
      await expect(startEngine(undefined, clock)).rejects.toThrow(
        `souzu is already running on ${dataDir} (pid ${engine.pid})`,
      )
      expect(alive(agent.pid as number)).toBe(true)
      // The port is free again.
      await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()
    } finally {
      agent.kill('SIGKILL')
      engine.kill('SIGKILL')
    }
  }, 30_000)

  it('waits for a port the engine before it is still letting go of', async () => {
    const { other, port } = await taken()
    setTimeout(() => other.close(), 500)
    const server = await takePort({ host: '127.0.0.1', port, dataDir: tmpdir() }, () => {
      return new Response('up')
    })
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe('up')
    server.close()
  })

  it('answers what is asked while it comes up once the board is there', async () => {
    const { other, port } = await taken()
    other.close()
    let ready: (res: Response) => void = () => {}
    const app = new Promise<Response>((r) => (ready = r))
    const server = await takePort({ host: '127.0.0.1', port, dataDir: tmpdir() }, () => app)
    let answered = false
    const asked = fetch(`http://127.0.0.1:${port}/api/boards`).then((res) => {
      answered = true
      return res.text()
    })
    await sleep(200)
    expect(answered).toBe(false)
    ready(new Response('the board'))
    expect(await asked).toBe('the board')
    server.close()
  })
})
