import { createStatusMap } from '@souzu/core'
import { describeStoreContract } from '@souzu/testkit'
import type mysql from 'mysql2/promise'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { describe, expect, it, vi } from 'vite-plus/test'
import { openPool } from './database'
import plugin from './index'
import { migrate } from './migrate'
import { createMysqlStore } from './store'
import { STORE_MIGRATIONS } from './store-migrations'

// Runs against a real mysql when the repo-root .env has MYSQL_URL; skipped in CI (D146).
const envFile = new URL('../../../.env', import.meta.url)
if (existsSync(envFile)) process.loadEnvFile(envFile)
const url = process.env['MYSQL_URL']

const ctx = {
  clock: { now: () => new Date() },
  configDir: '',
  dataDir: '',
  statuses: createStatusMap({}),
}

describe('mysql store plugin', () => {
  it('asks for the connection string before connecting', async () => {
    await expect(plugin.store?.(ctx, {})).rejects.toThrow('options.url')
  })

  it.each([
    ['mysql://u:p@localhost:3306', true],
    ['mysql://u:p@127.0.0.1', true],
    ['mysql://u:p@[::1]:3306', true],
    ['mysql://u:p@localhost?allowPublicKeyRetrieval=false', false],
    ['mysql://u:p@db.example.com', false],
    ['mysql://u:p@db.example.com?allowPublicKeyRetrieval=true', true],
  ])('takes the key of a server without TLS only on this machine or when told: %s', (at, takes) => {
    // Opens no connection until the first query.
    const { pool } = openPool(at) as unknown as {
      pool: { config: { connectionConfig: { allowPublicKeyRetrieval?: boolean } } }
    }
    expect(pool.config.connectionConfig.allowPublicKeyRetrieval === true).toBe(takes)
  })
})

if (url !== undefined && url !== '') {
  // A database of its own, dropped after.
  const scratch = async () => {
    const database = `t_${randomUUID().replaceAll('-', '')}`
    const admin = openPool(url)
    await admin.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`)
    return {
      database,
      admin,
      drop: async () => {
        await admin.query(`DROP DATABASE IF EXISTS ${database}`)
        await admin.end()
      },
    }
  }

  describeStoreContract('mysql', async (clock) => {
    const s = await scratch()
    const pool = openPool(url, s.database)
    await migrate(pool, 'store_migration', STORE_MIGRATIONS)
    return {
      store: createMysqlStore(pool, clock),
      teardown: async () => {
        await pool.end()
        await s.drop()
      },
    }
  })

  describe('mysql store plugin on a database', () => {
    it('migrates once however many engines start on it at the same time', async () => {
      const s = await scratch()
      const pools = [openPool(url, s.database), openPool(url, s.database)]
      try {
        expect(
          await Promise.all(pools.map((p) => migrate(p, 'store_migration', STORE_MIGRATIONS))),
        ).toEqual([STORE_MIGRATIONS.length, STORE_MIGRATIONS.length])
        const [rows] = await s.admin.query<mysql.RowDataPacket[]>(
          `SELECT version FROM ${s.database}.store_migration`,
        )
        expect(rows).toHaveLength(STORE_MIGRATIONS.length)
      } finally {
        await Promise.all(pools.map((p) => p.end()))
        await s.drop()
      }
    })

    it('keeps what was written for the next engine to start on it', async () => {
      const s = await scratch()
      try {
        const first = await plugin.store?.(ctx, { url, database: s.database })
        await first?.setPaused(false)
        const second = await plugin.store?.(ctx, { url, database: s.database })
        expect(await second?.isPaused()).toBe(false)
        await second?.setPaused(true)
        expect(await first?.isPaused()).toBe(true)
      } finally {
        await s.drop()
      }
    })

    it('puts its tables in a database of their own, souzu unless told, made if missing', async () => {
      const admin = openPool(url)
      const database = `t_${randomUUID().replaceAll('-', '')}`
      const tables = async (d: string) =>
        (
          await admin.query<mysql.RowDataPacket[]>(
            'SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?',
            [d],
          )
        )[0].map((r) => String(r['t']))
      try {
        await plugin.store?.(ctx, { url, database })
        expect(await tables(database)).toEqual(expect.arrayContaining(['run', 'store_migration']))
        await plugin.store?.(ctx, { url })
        expect(await tables('souzu')).toEqual(expect.arrayContaining(['run', 'store_migration']))
      } finally {
        await admin.query(`DROP DATABASE IF EXISTS ${database}`)
        await admin.end()
      }
    })

    it('lets a short command end once its queries are done, connections still open', () => {
      const script = `
        import { openPool } from ${JSON.stringify(new URL('./database.ts', import.meta.url).pathname)}
        const pool = openPool(process.env.MYSQL_URL)
        await pool.query('SELECT 1')`
      const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
        cwd: new URL('..', import.meta.url).pathname,
        timeout: 10_000,
        encoding: 'utf8',
      })
      expect([run.signal, run.status, run.stderr]).toEqual([null, 0, ''])
    }, 15_000)

    it('finds the live Runs without reading the finished ones, which only pile up', async () => {
      const s = await scratch()
      const pool = openPool(url, s.database)
      try {
        await migrate(pool, 'store_migration', STORE_MIGRATIONS)
        const store = createMysqlStore(pool, ctx.clock)
        const start = (target: string) =>
          store.createRun({
            target,
            item: target,
            rule: 'split',
            agent: 'fake',
            attempt: 1,
            from: 'ready-to-split',
            workspace: '/ws',
            leaseSeconds: 60,
          })
        for (let i = 0; i < 50; i++) await store.finishRun((await start(`T-${i}`)).id, 'succeeded')
        const live = await start('T-live')
        await pool.query('ANALYZE TABLE run')
        const asked = vi.spyOn(pool, 'query')
        expect((await store.liveRuns()).map((r) => r.id)).toEqual([live.id])
        const sql = asked.mock.calls[0]?.[0] as unknown as string
        const [plan] = await pool.query<mysql.RowDataPacket[]>(`EXPLAIN ${sql}`)
        expect(plan[0]).toMatchObject({ key: 'one_live_run', rows: 1 })
      } finally {
        await pool.end()
        await s.drop()
      }
    })

    it('takes writes of several engines or people at the same moment', async () => {
      const s = await scratch()
      const pool = openPool(url, s.database)
      try {
        await migrate(pool, 'store_migration', STORE_MIGRATIONS)
        const store = createMysqlStore(pool, ctx.clock)
        const at = '2026-12-31T00:00:00.000Z'
        const cards = Array.from({ length: 10 }, (_, i) => `T-${i}`)
        const turned = (i: number) => [...cards.slice(i), ...cards.slice(0, i)]
        await Promise.all(cards.map((ref) => store.setItemSprint([ref], '1', at)))
        expect(Object.keys(await store.itemSprints(cards))).toHaveLength(10)
        expect(Object.values(await store.everySprintMove()).flat()).toHaveLength(10)
        await Promise.all(
          cards.map((ref) => store.setStatusHistory(ref, [{ status: 'refining', at }])),
        )
        expect(Object.values(await store.everyStatusHistory()).flat()).toHaveLength(10)
        await Promise.all(cards.map((_, i) => store.setItemEpic(turned(i), 'EPIC-1')))
        expect(Object.keys(await store.itemEpics(cards))).toHaveLength(10)
        await Promise.all(cards.map((_, i) => store.setArchived(turned(i), at)))
        expect(await store.archivedItems()).toHaveLength(10)
      } finally {
        await pool.end()
        await s.drop()
      }
    })

    it('tells usernames apart by case, as the other stores do', async () => {
      const s = await scratch()
      const pool = openPool(url, s.database)
      try {
        await migrate(pool, 'store_migration', STORE_MIGRATIONS)
        const store = createMysqlStore(pool, ctx.clock)
        await store.createAccount({ username: 'eli', displayName: 'Eli', access: 'admin' })
        await store.createAccount({ username: 'Eli', displayName: 'Eli 2', access: 'member' })
        expect((await store.findAccount('Eli'))?.displayName).toBe('Eli 2')
      } finally {
        await pool.end()
        await s.drop()
      }
    })
  })
}
