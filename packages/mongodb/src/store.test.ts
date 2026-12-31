import { createStatusMap } from '@souzu/core'
import { describeStoreContract } from '@souzu/testkit'
import { MongoClient } from 'mongodb'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vite-plus/test'
import { notReplicated, openDatabase } from './database'
import plugin from './index'
import { createMongoStore, storeIndexes } from './store'

// Runs against a real MongoDB replica set when the repo-root .env has MONGODB_URL; skipped in
// CI (D146).
const envFile = new URL('../../../.env', import.meta.url)
if (existsSync(envFile)) process.loadEnvFile(envFile)
const url = process.env['MONGODB_URL']

const ctx = {
  clock: { now: () => new Date() },
  configDir: '',
  dataDir: '',
  statuses: createStatusMap({}),
}

describe('mongodb store plugin', () => {
  it('asks for the connection string before connecting', async () => {
    await expect(plugin.store?.(ctx, {})).rejects.toThrow('options.url')
  })

  it('takes a replica set or mongos, and says what to do on a lone server', () => {
    expect(notReplicated({ isWritablePrimary: true, setName: 'rs0' })).toBeUndefined()
    expect(notReplicated({ isWritablePrimary: true, msg: 'isdbgrid' })).toBeUndefined()
    expect(notReplicated({ isWritablePrimary: true })).toContain('--replSet')
  })
})

if (url !== undefined && url !== '') {
  const scratch = () => `t_${randomUUID().replaceAll('-', '')}`
  const drop = async (database: string) => {
    const client = await new MongoClient(url).connect()
    await client.db(database).dropDatabase()
    await client.close()
  }

  describeStoreContract('mongodb', async (clock) => {
    const database = scratch()
    const mongo = await openDatabase(url, database)
    await storeIndexes(mongo)
    return {
      store: createMongoStore(mongo, clock),
      teardown: async () => {
        await mongo.db.dropDatabase()
        await mongo.client.close()
      },
    }
  })

  describe('mongodb store plugin on a server', () => {
    it('keeps what was written for the next engine to start on it', async () => {
      const database = scratch()
      try {
        const first = await plugin.store?.(ctx, { url, database })
        await first?.setPaused(false)
        const second = await plugin.store?.(ctx, { url, database })
        expect(await second?.isPaused()).toBe(false)
        await second?.setPaused(true)
        expect(await first?.isPaused()).toBe(true)
      } finally {
        await drop(database)
      }
    })

    it('reads the live Runs and the history of the items asked for through an index', async () => {
      const mongo = await openDatabase(url, scratch())
      try {
        await storeIndexes(mongo)
        const store = createMongoStore(mongo, ctx.clock)
        const run = await store.createRun({
          target: 'T-1',
          item: 'T-1',
          rule: 'split',
          agent: 'fake',
          attempt: 1,
          from: 'ready-to-split',
          workspace: '/ws',
          leaseSeconds: 60,
        })
        await store.addStatusChange('T-1', { status: 'refining', at: run.startedAt })
        await store.setItemSprint(['T-1'], '1', run.startedAt)
        await mongo.db.command({ profile: 2 })
        await store.liveRuns()
        await store.statusHistory(['T-1'])
        await store.forgetItemSprint('T-1')
        await mongo.db.command({ profile: 0 })
        const planOf = async (collection: string, op: string) =>
          (
            await mongo.db
              .collection('system.profile')
              .findOne({ ns: `${mongo.db.databaseName}.${collection}`, op })
          )?.['planSummary']
        expect([
          await planOf('runs', 'query'),
          await planOf('status_changes', 'query'),
          await planOf('sprint_moves', 'remove'),
        ]).toEqual(['IXSCAN { state: 1 }', 'IXSCAN { ref: 1, seq: 1 }', 'IXSCAN { ref: 1 }'])
      } finally {
        await mongo.db.dropDatabase()
        await mongo.client.close()
      }
    })

    it('tells usernames apart by case, as the other stores do', async () => {
      const mongo = await openDatabase(url, scratch())
      try {
        await storeIndexes(mongo)
        const store = createMongoStore(mongo, ctx.clock)
        await store.createAccount({ username: 'eli', displayName: 'Eli', access: 'admin' })
        await store.createAccount({ username: 'Eli', displayName: 'Eli 2', access: 'member' })
        expect((await store.findAccount('Eli'))?.displayName).toBe('Eli 2')
      } finally {
        await mongo.db.dropDatabase()
        await mongo.client.close()
      }
    })
  })
}
