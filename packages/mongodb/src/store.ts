import {
  InvalidInput,
  NotFound,
  RunConflict,
  SettingsConflict,
  type Access,
  type Account,
  type ApiToken,
  type CancelMode,
  type CancelReason,
  type Clock,
  type Outcome,
  type Run,
  type SettingsVersion,
  movesByRef,
  type Sprint,
  type StorePort,
  type Verdict,
} from '@souzu/core'
// Fields left unset are stored as null, so a filter on null matches them exactly.
import { historyOf, later, optional } from '@souzu/store-rows'
import type { Document } from 'mongodb'
import { randomUUID } from 'node:crypto'
import { isDuplicate, next, transaction, type ByString, type Mongo } from './database'

function toRun(d: Document): Run {
  return {
    id: String(d['_id']),
    target: String(d['target']),
    item: String(d['item']),
    rule: String(d['rule']),
    agent: String(d['agent']),
    attempt: Number(d['attempt']),
    ...optional('from', d['from']),
    ...optional('to', d['to']),
    ...optional('sessionId', d['sessionId']),
    ...(typeof d['processHost'] === 'string' && typeof d['processPid'] === 'number'
      ? { process: { host: d['processHost'], pid: d['processPid'] } }
      : {}),
    workspace: String(d['workspace']),
    state: d['state'] as Run['state'],
    ...(optional('outcome', d['outcome']) as { outcome?: Outcome }),
    ...(optional('verdict', d['verdict']) as { verdict?: Verdict }),
    ...optional('summary', d['summary']),
    produced: { questions: Number(d['producedQuestions']), tasks: Number(d['producedTasks']) },
    ...(typeof d['denials'] === 'string'
      ? { denials: JSON.parse(d['denials']) as NonNullable<Run['denials']> }
      : {}),
    ...optional('cancelRequestedAt', d['cancelRequestedAt']),
    ...(optional('cancelMode', d['cancelMode']) as { cancelMode?: CancelMode }),
    ...(optional('cancelRequestedBy', d['cancelRequestedBy']) as {
      cancelRequestedBy?: CancelReason
    }),
    leaseUntil: String(d['leaseUntil']),
    startedAt: String(d['startedAt']),
    lastActivityAt: String(d['lastActivityAt']),
    ...optional('finishedAt', d['finishedAt']),
  }
}

function toAccount(d: Document): Account {
  return {
    userId: String(d['_id']),
    username: String(d['username']),
    displayName: String(d['displayName']),
    access: d['access'] as Access,
    disabled: d['disabledAt'] !== null,
    createdAt: String(d['createdAt']),
    ...(typeof d['externalId'] === 'string' ? { externalId: d['externalId'] } : {}),
  }
}

function toApiToken(d: Document): ApiToken {
  return {
    id: String(d['_id']),
    userId: String(d['userId']),
    name: String(d['name']),
    ...optional('expiresAt', d['expiresAt']),
    createdAt: String(d['createdAt']),
  }
}

function toSettings(d: Document): SettingsVersion {
  return {
    version: Number(d['version']),
    value: JSON.parse(String(d['value'])),
    savedBy: String(d['savedBy']),
    savedAt: String(d['savedAt']),
  }
}

// What the store needs to hold, made where missing; each call is a no-op once they are there.
export async function storeIndexes({ db }: Mongo): Promise<void> {
  // invariant 1: at most one live Run per target
  await db
    .collection('runs')
    .createIndex(
      { target: 1 },
      { name: 'one_live_run', unique: true, partialFilterExpression: { state: 'running' } },
    )
  // one_live_run leads with the target, so it cannot find the live ones of every target.
  await db
    .collection('runs')
    .createIndex({ state: 1 }, { partialFilterExpression: { state: 'running' } })
  await db.collection('runs').createIndex({ target: 1, startedAt: -1, seq: -1 })
  await db.collection('accounts').createIndex({ username: 1 }, { unique: true })
  await db
    .collection('accounts')
    .createIndex(
      { externalId: 1 },
      { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } },
    )
  await db.collection('api_tokens').createIndex({ tokenHash: 1 }, { unique: true })
  await db.collection('api_tokens').createIndex({ userId: 1, seq: 1 })
  await db.collection('status_changes').createIndex({ ref: 1, seq: 1 })
  await db.collection('sprint_moves').createIndex({ ref: 1 })
  await db.collection('settings').createIndex({ doc: 1, version: -1 }, { unique: true })
}

const NEWEST_FIRST = { startedAt: -1, seq: -1 } as const

// Documents are keyed by the store's own ids. Every compare-and-set is one filtered write:
// engines on other machines write the same documents.
export function createMongoStore(mongo: Mongo, clock: Clock): StorePort {
  const { client, db } = mongo
  const runs = db.collection<ByString>('runs')
  const engine = db.collection<ByString>('engine_state')
  const accounts = db.collection<ByString>('accounts')
  const sessions = db.collection<ByString>('sessions')
  const tokens = db.collection<ByString>('api_tokens')
  const statuses = db.collection<ByString>('unit_status')
  const links = db.collection<ByString>('source_links')
  const sprintDocs = db.collection<ByString>('sprints')
  const sprintItems = db.collection<ByString>('sprint_items')
  const epicDocs = db.collection<ByString>('epics')
  const epicItems = db.collection<ByString>('epic_items')
  const assigneeDocs = db.collection<ByString>('item_assignees')
  const dueDocs = db.collection<ByString>('item_due_dates')
  const criteriaDocs = db.collection<ByString>('item_criteria')
  const estimateDocs = db.collection<ByString>('item_estimates')
  const moveDocs = db.collection<Document>('sprint_moves')
  const changeDocs = db.collection<Document>('status_changes')
  const phaseDocs = db.collection<ByString>('roadmap_phases')
  const placementDocs = db.collection<ByString>('roadmap_epics')
  const archived = db.collection<ByString>('archived_items')
  const settings = db.collection<Document>('settings')
  async function get(id: string): Promise<Run> {
    const d = await runs.findOne({ _id: id })
    if (d === null) throw new NotFound(`Run ${id} does not exist`)
    return toRun(d)
  }

  async function account(userId: string): Promise<Account | undefined> {
    const d = await accounts.findOne({ _id: userId })
    return d === null ? undefined : toAccount(d)
  }

  return {
    async createRun(run) {
      const now = clock.now().toISOString()
      const id = randomUUID()
      try {
        await runs.insertOne({
          _id: id,
          seq: await next(db, 'run'),
          target: run.target,
          item: run.item,
          rule: run.rule,
          agent: run.agent,
          attempt: run.attempt,
          from: run.from ?? null,
          to: null,
          workspace: run.workspace,
          state: 'running',
          outcome: null,
          verdict: null,
          summary: null,
          leaseUntil: later(clock, run.leaseSeconds),
          startedAt: now,
          lastActivityAt: now,
          finishedAt: null,
          producedQuestions: 0,
          producedTasks: 0,
          cancelRequestedAt: null,
          cancelMode: null,
          cancelRequestedBy: null,
          sessionId: null,
          denials: null,
          processHost: null,
          processPid: null,
        })
      } catch (e) {
        if (isDuplicate(e)) throw new RunConflict(`${run.target} already has a live Run`)
        throw e
      }
      return get(id)
    },
    getRun: get,
    async renewLease(id, leaseSeconds) {
      await runs.updateOne(
        { _id: id, state: 'running' },
        { $set: { leaseUntil: later(clock, leaseSeconds) } },
      )
    },
    async touch(id) {
      await runs.updateOne(
        { _id: id, state: 'running' },
        { $set: { lastActivityAt: clock.now().toISOString() } },
      )
    },
    async recordSession(id, sessionId) {
      await runs.updateOne({ _id: id }, { $set: { sessionId } })
    },
    async recordProcess(id, host, pid) {
      await runs.updateOne({ _id: id }, { $set: { processHost: host, processPid: pid } })
    },
    async recordDenials(id, denials) {
      await runs.updateOne({ _id: id }, { $set: { denials: JSON.stringify(denials) } })
    },
    async report(id, verdict, summary) {
      const { matchedCount } = await runs.updateOne(
        { _id: id, state: 'running', verdict: null },
        { $set: { verdict, summary } },
      )
      if (matchedCount === 0) {
        const run = await get(id)
        throw new InvalidInput(
          run.state === 'finished' ? 'this Run is over' : 'the result was already reported',
        )
      }
    },
    async bumpProduced(id, key) {
      await runs.updateOne(
        { _id: id },
        { $inc: { [key === 'questions' ? 'producedQuestions' : 'producedTasks']: 1 } },
      )
    },
    async finishRun(id, outcome, to) {
      await runs.updateOne(
        { _id: id, state: 'running' },
        {
          $set: {
            state: 'finished',
            outcome,
            finishedAt: clock.now().toISOString(),
            to: to ?? null,
          },
        },
      )
    },
    // One $set stage reads the document as it was, so each field is worked out from before.
    async requestCancel(id, mode, by) {
      const hard = { $eq: ['$cancelMode', 'hard'] }
      await runs.updateOne({ _id: id, state: 'running' }, [
        {
          $set: {
            cancelRequestedAt: { $ifNull: ['$cancelRequestedAt', clock.now().toISOString()] },
            cancelRequestedBy: {
              $cond: [
                hard,
                '$cancelRequestedBy',
                mode === 'hard' ? by : { $ifNull: ['$cancelRequestedBy', by] },
              ],
            },
            cancelMode: { $cond: [hard, 'hard', mode] },
          },
        },
      ])
    },
    // Running is what gets written, so a new store starts paused (D114).
    async isPaused() {
      return (await engine.findOne({ _id: 'running' })) === null
    },
    async setPaused(paused) {
      if (paused) await engine.deleteOne({ _id: 'running' })
      else await engine.updateOne({ _id: 'running' }, { $set: { value: 'true' } }, { upsert: true })
    },
    async liveRuns() {
      return (await runs.find({ state: 'running' }).sort(NEWEST_FIRST).toArray()).map(toRun)
    },
    async runsFor(target) {
      return (await runs.find({ target }).sort(NEWEST_FIRST).toArray()).map(toRun)
    },
    async runsSince(at) {
      return (
        await runs
          .find({ startedAt: { $gte: at } })
          .sort(NEWEST_FIRST)
          .toArray()
      ).map(toRun)
    },
    async latestRunsEndedIn(outcome) {
      return (
        await runs
          .aggregate([
            { $sort: { target: 1, ...NEWEST_FIRST } },
            { $group: { _id: '$target', newest: { $first: '$$ROOT' } } },
            { $replaceWith: '$newest' },
            { $match: { outcome } },
            { $sort: NEWEST_FIRST },
          ])
          .toArray()
      ).map(toRun)
    },
    async latestSettings(doc) {
      const d = await settings.findOne({ doc }, { sort: { version: -1 } })
      return d === null ? undefined : toSettings(d)
    },
    async saveSettings(doc, expected, value, savedBy) {
      const latest = (await settings.findOne({ doc }, { sort: { version: -1 } }))?.['version']
      const conflict = () =>
        new SettingsConflict(`the ${doc} settings were saved by someone else meanwhile`)
      if ((latest === undefined ? undefined : Number(latest)) !== expected) throw conflict()
      const saved: SettingsVersion = {
        version: (expected ?? 0) + 1,
        value,
        savedBy,
        savedAt: clock.now().toISOString(),
      }
      try {
        // The JSON text as saved, so a document reads back exactly as it was written.
        await settings.insertOne({
          doc,
          version: saved.version,
          value: JSON.stringify(value),
          savedBy,
          savedAt: saved.savedAt,
        })
      } catch (e) {
        // Another save took this version between the read and the write.
        if (isDuplicate(e)) throw conflict()
        throw e
      }
      return saved
    },
    async settingsHistory(doc) {
      return (await settings.find({ doc }).sort({ version: -1 }).toArray()).map(toSettings)
    },
    async unitStatuses(refs) {
      if (refs.length === 0) return {}
      const found = await statuses.find({ _id: { $in: [...refs] } }).toArray()
      return Object.fromEntries(
        found.map((d) => [
          String(d['_id']),
          {
            status: String(d['status']),
            ...(typeof d['from'] === 'string' ? { from: d['from'] } : {}),
            ...(typeof d['at'] === 'string' ? { at: d['at'] } : {}),
          },
        ]),
      )
    },
    async sourceLinks() {
      return (await links.find({}).toArray()).map((d) => ({
        issue: String(d['_id']),
        ref: String(d['ref']),
        closed: d['closed'] === true,
        assignees: Array.isArray(d['assignees']) ? (d['assignees'] as string[]) : [],
        ...(typeof d['closing'] === 'string' ? { closing: d['closing'] } : {}),
      }))
    },
    async saveSourceLink(link) {
      await links.updateOne(
        { _id: link.issue },
        link.closing === undefined
          ? {
              $set: { ref: link.ref, closed: link.closed, assignees: [...link.assignees] },
              $unset: { closing: '' },
            }
          : {
              $set: {
                ref: link.ref,
                closed: link.closed,
                assignees: [...link.assignees],
                closing: link.closing,
              },
            },
        { upsert: true },
      )
    },
    async sprints() {
      return (await sprintDocs.find({}).sort({ seq: 1 }).toArray()).map((d): Sprint => ({
        id: String(d['_id']),
        name: String(d['name']),
        goal: String(d['goal']),
        state: String(d['state']) as Sprint['state'],
        ...optional('startDate', d['startDate']),
        ...optional('endDate', d['endDate']),
        ...optional('startedAt', d['startedAt']),
        ...optional('completedAt', d['completedAt']),
      }))
    },
    async saveSprint(s) {
      await sprintDocs.updateOne(
        { _id: s.id },
        {
          $set: {
            name: s.name,
            goal: s.goal,
            state: s.state,
            startDate: s.startDate ?? null,
            endDate: s.endDate ?? null,
            startedAt: s.startedAt ?? null,
            completedAt: s.completedAt ?? null,
          },
          $setOnInsert: { seq: await next(db, 'sprint') },
        },
        { upsert: true },
      )
    },
    async itemSprints(refs) {
      if (refs.length === 0) return {}
      const found = await sprintItems.find({ _id: { $in: [...refs] } }).toArray()
      return Object.fromEntries(found.map((d) => [String(d['_id']), String(d['sprint'])]))
    },
    async epics() {
      return (await epicDocs.find({}).sort({ seq: 1 }).toArray()).map((d) => ({
        ref: String(d['_id']),
        title: String(d['title']),
        ...optional('issue', d['issue']),
      }))
    },
    async saveEpic(e) {
      await epicDocs.updateOne(
        { _id: e.ref },
        {
          $set: { title: e.title, issue: e.issue ?? null },
          $setOnInsert: { seq: await next(db, 'epic') },
        },
        { upsert: true },
      )
    },
    async deleteEpic(ref) {
      await epicItems.deleteMany({ epic: ref })
      await epicDocs.deleteOne({ _id: ref })
    },
    async itemEpics(refs) {
      if (refs.length === 0) return {}
      const found = await epicItems.find({ _id: { $in: [...refs] } }).toArray()
      return Object.fromEntries(found.map((d) => [String(d['_id']), String(d['epic'])]))
    },
    async setItemEpic(refs, epic) {
      if (refs.length === 0) return
      if (epic === undefined) await epicItems.deleteMany({ _id: { $in: [...refs] } })
      else
        await epicItems.bulkWrite(
          refs.map((ref) => ({
            updateOne: { filter: { _id: ref }, update: { $set: { epic } }, upsert: true },
          })),
        )
    },
    async itemAssignees(refs) {
      if (refs.length === 0) return {}
      const found = await assigneeDocs.find({ _id: { $in: [...refs] } }).toArray()
      return Object.fromEntries(found.map((d) => [String(d['_id']), String(d['userId'])]))
    },
    async setItemAssignee(ref, userId) {
      if (userId === undefined) await assigneeDocs.deleteOne({ _id: ref })
      else await assigneeDocs.updateOne({ _id: ref }, { $set: { userId } }, { upsert: true })
    },
    async itemDueDates(refs) {
      if (refs.length === 0) return {}
      const found = await dueDocs.find({ _id: { $in: [...refs] } }).toArray()
      return Object.fromEntries(found.map((d) => [String(d['_id']), String(d['day'])]))
    },
    async setItemDueDate(ref, day) {
      if (day === undefined) await dueDocs.deleteOne({ _id: ref })
      else await dueDocs.updateOne({ _id: ref }, { $set: { day } }, { upsert: true })
    },
    async itemEstimates(refs) {
      if (refs.length === 0) return {}
      const found = await estimateDocs.find({ _id: { $in: [...refs] } }).toArray()
      return Object.fromEntries(found.map((d) => [String(d['_id']), Number(d['points'])]))
    },
    async setItemEstimate(ref, points) {
      if (points === undefined) await estimateDocs.deleteOne({ _id: ref })
      else await estimateDocs.updateOne({ _id: ref }, { $set: { points } }, { upsert: true })
    },
    async itemCriteria(refs) {
      if (refs.length === 0) return {}
      const found = await criteriaDocs.find({ _id: { $in: [...refs] } }).toArray()
      return Object.fromEntries(found.map((d) => [String(d['_id']), String(d['body'])]))
    },
    async setItemCriteria(ref, text) {
      if (text === undefined) await criteriaDocs.deleteOne({ _id: ref })
      else await criteriaDocs.updateOne({ _id: ref }, { $set: { body: text } }, { upsert: true })
    },
    async statusHistory(refs) {
      if (refs.length === 0) return {}
      const found = await changeDocs
        .find({ ref: { $in: [...refs] } })
        .sort({ seq: 1 })
        .toArray()
      return historyOf(found)
    },
    async everyStatusHistory() {
      return historyOf(await changeDocs.find({}).sort({ seq: 1 }).toArray())
    },
    async addStatusChange(ref, change) {
      await changeDocs.insertOne({ ref, ...change, seq: await next(db, 'status_change') })
    },
    async setStatusHistory(ref, changes) {
      const docs: Document[] = []
      for (const c of changes)
        docs.push({ ref, status: c.status, at: c.at, seq: await next(db, 'status_change') })
      await transaction(client, async (session) => {
        await changeDocs.deleteMany({ ref }, { session })
        if (docs.length > 0) await changeDocs.insertMany(docs, { session })
      })
    },
    async roadmapPhases() {
      return (await phaseDocs.find({}).sort({ seq: 1 }).toArray()).map((d) => ({
        id: String(d['_id']),
        epic: String(d['epic']),
        type: String(d['type']),
        start: String(d['start']),
        end: String(d['end']),
      }))
    },
    async savePhase(p) {
      await phaseDocs.updateOne(
        { _id: p.id },
        {
          $set: { epic: p.epic, type: p.type, start: p.start, end: p.end },
          $setOnInsert: { seq: await next(db, 'roadmap_phase') },
        },
        { upsert: true },
      )
    },
    async deletePhase(id) {
      await phaseDocs.deleteOne({ _id: id })
    },
    async epicPlacements() {
      return (await placementDocs.find({}).sort({ _id: 1 }).toArray()).map((d) => ({
        epic: String(d['_id']),
        ...optional('tag', d['tag']),
        ...optional('category', d['category']),
        position: Number(d['position']),
      }))
    },
    async savePlacement(p) {
      await placementDocs.updateOne(
        { _id: p.epic },
        { $set: { tag: p.tag ?? null, category: p.category ?? null, position: p.position } },
        { upsert: true },
      )
    },
    async forgetEpic(epic) {
      await phaseDocs.deleteMany({ epic })
      await placementDocs.deleteOne({ _id: epic })
    },
    async archivedItems() {
      return (await archived.find({}).sort({ at: 1, _id: 1 }).toArray()).map((d) => ({
        ref: String(d['_id']),
        at: String(d['at']),
      }))
    },
    async setArchived(refs, at) {
      if (refs.length === 0) return
      if (at === undefined) await archived.deleteMany({ _id: { $in: [...refs] } })
      else
        await archived.bulkWrite(
          refs.map((ref) => ({
            updateOne: { filter: { _id: ref }, update: { $setOnInsert: { at } }, upsert: true },
          })),
        )
    },
    async everySprintMove() {
      const found = await moveDocs.find<Record<string, unknown>>({}).sort({ seq: 1 }).toArray()
      return movesByRef(found)
    },
    async forgetItemSprint(ref) {
      await transaction(client, async (session) => {
        await sprintItems.deleteOne({ _id: ref }, { session })
        await moveDocs.deleteMany({ ref }, { session })
      })
    },
    async setItemSprint(refs, sprint, at) {
      if (refs.length === 0) return
      const seqs = new Map<string, number>()
      for (const ref of refs) seqs.set(ref, await next(db, 'sprint_move'))
      await transaction(client, async (session) => {
        const found = await sprintItems.find({ _id: { $in: [...refs] } }, { session }).toArray()
        const held = new Map(found.map((d) => [String(d['_id']), String(d['sprint'])]))
        const moved = refs.filter((r) => held.get(r) !== sprint)
        if (moved.length > 0)
          await moveDocs.insertMany(
            moved.map((ref) => ({ ref, sprint: sprint ?? null, at, seq: seqs.get(ref) })),
            { session },
          )
        if (sprint === undefined)
          await sprintItems.deleteMany({ _id: { $in: [...refs] } }, { session })
        else
          await sprintItems.bulkWrite(
            refs.map((ref) => ({
              updateOne: { filter: { _id: ref }, update: { $set: { sprint } }, upsert: true },
            })),
            { session },
          )
      })
    },
    // Each case is one write, so two engines setting the same ref cannot both win.
    async setUnitStatus(ref, expected, entry) {
      if (expected === undefined && entry === undefined)
        return (await statuses.findOne({ _id: ref })) === null
      const doc = (e: NonNullable<typeof entry>) => ({
        status: e.status,
        from: e.from ?? null,
        at: e.at ?? null,
      })
      if (expected === undefined)
        try {
          await statuses.insertOne({ _id: ref, ...doc(entry as NonNullable<typeof entry>) })
          return true
        } catch (e) {
          if (isDuplicate(e)) return false
          throw e
        }
      const held = { _id: ref, ...doc(expected) }
      if (entry === undefined) return (await statuses.deleteOne(held)).deletedCount === 1
      return (await statuses.updateOne(held, { $set: doc(entry) })).matchedCount === 1
    },
    async createAccount(a) {
      const userId = a.userId ?? randomUUID()
      try {
        await accounts.insertOne({
          _id: userId,
          seq: await next(db, 'account'),
          username: a.username,
          displayName: a.displayName,
          access: a.access,
          passwordHash: a.passwordHash ?? null,
          externalId: a.externalId ?? null,
          disabledAt: null,
          createdAt: clock.now().toISOString(),
        })
      } catch (e) {
        if (isDuplicate(e)) throw new InvalidInput(`the username ${a.username} is taken`)
        throw e
      }
      return (await account(userId)) as Account
    },
    getAccount: account,
    async findAccount(username) {
      const d = await accounts.findOne({ username })
      return d === null ? undefined : toAccount(d)
    },
    async findAccountByExternalId(externalId) {
      const d = await accounts.findOne({ externalId })
      return d === null ? undefined : toAccount(d)
    },
    async listAccounts() {
      return (await accounts.find().sort({ createdAt: 1, seq: 1 }).toArray()).map(toAccount)
    },
    async updateAccount(userId, change) {
      if ((await account(userId)) === undefined) throw new NotFound(`no account ${userId}`)
      const set: Document = {}
      if (change.displayName !== undefined) set['displayName'] = change.displayName
      if (change.access !== undefined) set['access'] = change.access
      if (change.externalId !== undefined) set['externalId'] = change.externalId
      try {
        if (Object.keys(set).length > 0) await accounts.updateOne({ _id: userId }, { $set: set })
      } catch (e) {
        if (isDuplicate(e))
          throw new InvalidInput(`another account is bound to ${change.externalId}`)
        throw e
      }
      if (change.disabled !== undefined)
        await accounts.updateOne({ _id: userId }, [
          {
            $set: {
              disabledAt: change.disabled
                ? { $ifNull: ['$disabledAt', clock.now().toISOString()] }
                : null,
            },
          },
        ])
      return (await account(userId)) as Account
    },
    async passwordHash(userId) {
      const hash = (await accounts.findOne({ _id: userId }))?.['passwordHash']
      return typeof hash === 'string' ? hash : undefined
    },
    async setPasswordHash(userId, hash) {
      await accounts.updateOne({ _id: userId }, { $set: { passwordHash: hash } })
    },
    async deleteAccount(userId) {
      await transaction(client, async (session) => {
        await sessions.deleteMany({ userId }, { session })
        await tokens.deleteMany({ userId }, { session })
        await accounts.deleteOne({ _id: userId }, { session })
      })
    },
    async createSession(tokenHash, s) {
      await sessions.insertOne({
        _id: tokenHash,
        userId: s.userId,
        ttl: s.ttl,
        expiresAt: s.expiresAt ?? null,
        createdAt: clock.now().toISOString(),
      })
    },
    async getSession(tokenHash) {
      const d = await sessions.findOne({ _id: tokenHash })
      if (d === null) return undefined
      return {
        userId: String(d['userId']),
        ttl: String(d['ttl']),
        ...optional('expiresAt', d['expiresAt']),
        createdAt: String(d['createdAt']),
      }
    },
    async deleteSession(tokenHash) {
      await sessions.deleteOne({ _id: tokenHash })
    },
    async createApiToken(tokenHash, token) {
      const d = {
        _id: randomUUID(),
        seq: await next(db, 'api_token'),
        userId: token.userId,
        name: token.name,
        tokenHash,
        expiresAt: token.expiresAt ?? null,
        createdAt: clock.now().toISOString(),
      }
      await tokens.insertOne(d)
      return toApiToken(d)
    },
    async apiTokenByHash(tokenHash) {
      const d = await tokens.findOne({ tokenHash })
      return d === null ? undefined : toApiToken(d)
    },
    async apiTokensOf(userId) {
      return (await tokens.find({ userId }).sort({ seq: 1 }).toArray()).map(toApiToken)
    },
    async deleteApiToken(id) {
      await tokens.deleteOne({ _id: id })
    },
  }
}
