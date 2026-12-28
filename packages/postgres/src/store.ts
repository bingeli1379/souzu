import {
  InvalidInput,
  NotFound,
  RunConflict,
  SettingsConflict,
  type Account,
  type Clock,
  type Run,
  type SettingsVersion,
  movesByRef,
  type Sprint,
  type StorePort,
} from '@souzu/core'
import {
  historyOf,
  later,
  optional,
  toAccount,
  toApiToken,
  toRun,
  toSettings,
  type Row,
} from '@souzu/store-rows'
import { randomUUID } from 'node:crypto'
import type pg from 'pg'

const isUniqueViolation = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === '23505'

const NEWEST_FIRST = 'ORDER BY started_at DESC, seq DESC'

export function createPostgresStore(pool: pg.Pool, clock: Clock): StorePort {
  const rows = async (sql: string, params: unknown[] = []): Promise<Row[]> =>
    (await pool.query<Row>(sql, params)).rows
  const first = async (sql: string, params: unknown[] = []): Promise<Row | undefined> =>
    (await rows(sql, params))[0]
  const changed = async (sql: string, params: unknown[] = []): Promise<number> =>
    (await pool.query(sql, params)).rowCount ?? 0

  async function account(userId: string): Promise<Account | undefined> {
    const row = await first('SELECT * FROM account WHERE user_id = $1', [userId])
    return row === undefined ? undefined : toAccount(row)
  }

  async function get(id: string): Promise<Run> {
    const row = await first('SELECT * FROM run WHERE id = $1', [id])
    if (row === undefined) throw new NotFound(`Run ${id} does not exist`)
    return toRun(row)
  }

  return {
    async createRun(run) {
      const now = clock.now().toISOString()
      try {
        const row = await first(
          `INSERT INTO run (id, target, item, rule, agent, attempt, from_status, workspace, state,
             lease_until, started_at, last_activity_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'running', $9, $10, $10) RETURNING *`,
          [
            randomUUID(),
            run.target,
            run.item,
            run.rule,
            run.agent,
            run.attempt,
            run.from,
            run.workspace,
            later(clock, run.leaseSeconds),
            now,
          ],
        )
        return toRun(row as Row)
      } catch (e) {
        if (isUniqueViolation(e)) throw new RunConflict(`${run.target} already has a live Run`)
        throw e
      }
    },
    getRun: get,
    async renewLease(id, leaseSeconds) {
      await changed("UPDATE run SET lease_until = $1 WHERE id = $2 AND state = 'running'", [
        later(clock, leaseSeconds),
        id,
      ])
    },
    async touch(id) {
      await changed("UPDATE run SET last_activity_at = $1 WHERE id = $2 AND state = 'running'", [
        clock.now().toISOString(),
        id,
      ])
    },
    async recordSession(id, sessionId) {
      await changed('UPDATE run SET session_id = $1 WHERE id = $2', [sessionId, id])
    },
    async recordProcess(id, host, pid) {
      await changed('UPDATE run SET process_host = $1, process_pid = $2 WHERE id = $3', [
        host,
        pid,
        id,
      ])
    },
    async recordDenials(id, denials) {
      await changed('UPDATE run SET denials = $1 WHERE id = $2', [JSON.stringify(denials), id])
    },
    async report(id, verdict, summary) {
      const n = await changed(
        "UPDATE run SET verdict = $1, summary = $2 WHERE id = $3 AND state = 'running' AND verdict IS NULL",
        [verdict, summary, id],
      )
      if (n === 0) {
        const run = await get(id)
        throw new InvalidInput(
          run.state === 'finished' ? 'this Run is over' : 'the result was already reported',
        )
      }
    },
    async bumpProduced(id, key) {
      const column = key === 'questions' ? 'produced_questions' : 'produced_tasks'
      await changed(`UPDATE run SET ${column} = ${column} + 1 WHERE id = $1`, [id])
    },
    async finishRun(id, outcome, to) {
      await changed(
        "UPDATE run SET state = 'finished', outcome = $1, finished_at = $2, to_status = $3 WHERE id = $4 AND state = 'running'",
        [outcome, clock.now().toISOString(), to ?? null, id],
      )
    },
    async requestCancel(id, mode, by) {
      await changed(
        `UPDATE run SET cancel_requested_at = COALESCE(cancel_requested_at, $1),
           cancel_requested_by = CASE
             WHEN cancel_mode = 'hard' THEN cancel_requested_by
             WHEN $2::text = 'hard' THEN $3::text
             ELSE COALESCE(cancel_requested_by, $3::text) END,
           cancel_mode = CASE WHEN cancel_mode = 'hard' THEN 'hard' ELSE $2::text END
         WHERE id = $4 AND state = 'running'`,
        [clock.now().toISOString(), mode, by, id],
      )
    },
    // Running is what gets written, so a new store starts paused (D114).
    async isPaused() {
      return (await first("SELECT 1 FROM engine_state WHERE key = 'running'")) === undefined
    },
    async setPaused(paused) {
      if (paused) await changed("DELETE FROM engine_state WHERE key = 'running'")
      else
        await changed(
          "INSERT INTO engine_state VALUES ('running', 'true') ON CONFLICT (key) DO NOTHING",
        )
    },
    async liveRuns() {
      return (await rows(`SELECT * FROM run WHERE state = 'running' ${NEWEST_FIRST}`)).map(toRun)
    },
    async runsFor(target) {
      return (await rows(`SELECT * FROM run WHERE target = $1 ${NEWEST_FIRST}`, [target])).map(
        toRun,
      )
    },
    async runsSince(at) {
      return (await rows(`SELECT * FROM run WHERE started_at >= $1 ${NEWEST_FIRST}`, [at])).map(
        toRun,
      )
    },
    async latestRunsEndedIn(outcome) {
      return (
        await rows(
          `SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY target ${NEWEST_FIRST}) AS n FROM run) newest
           WHERE n = 1 AND outcome = $1`,
          [outcome],
        )
      ).map(toRun)
    },
    async latestSettings(doc) {
      const row = await first(
        'SELECT * FROM settings_version WHERE doc = $1 ORDER BY version DESC LIMIT 1',
        [doc],
      )
      return row === undefined ? undefined : toSettings(row)
    },
    async saveSettings(doc, expected, value, savedBy) {
      const row = await first('SELECT MAX(version) AS v FROM settings_version WHERE doc = $1', [
        doc,
      ])
      const latest = row?.['v'] === null || row === undefined ? undefined : Number(row['v'])
      const conflict = () =>
        new SettingsConflict(`the ${doc} settings were saved by someone else meanwhile`)
      if (latest !== expected) throw conflict()
      const saved: SettingsVersion = {
        version: (expected ?? 0) + 1,
        value,
        savedBy,
        savedAt: clock.now().toISOString(),
      }
      try {
        await changed('INSERT INTO settings_version VALUES ($1, $2, $3, $4, $5)', [
          doc,
          saved.version,
          JSON.stringify(value),
          savedBy,
          saved.savedAt,
        ])
      } catch (e) {
        // Another save took this version between the read and the write.
        if (isUniqueViolation(e)) throw conflict()
        throw e
      }
      return saved
    },
    async settingsHistory(doc) {
      return (
        await rows('SELECT * FROM settings_version WHERE doc = $1 ORDER BY version DESC', [doc])
      ).map(toSettings)
    },
    async unitStatuses(refs) {
      if (refs.length === 0) return {}
      const found = await rows(
        'SELECT ref, status, moving_from, recorded_at FROM unit_status WHERE ref = ANY($1)',
        [[...refs]],
      )
      return Object.fromEntries(
        found.map((r) => {
          const from = r['moving_from']
          const at = r['recorded_at']
          return [
            String(r['ref']),
            {
              status: String(r['status']),
              ...(typeof from === 'string' ? { from } : {}),
              ...(typeof at === 'string' ? { at } : {}),
            },
          ]
        }),
      )
    },
    async sourceLinks() {
      return (await rows('SELECT issue, ref, closed, assignees, closing FROM source_link', [])).map(
        (r) => ({
          issue: String(r['issue']),
          ref: String(r['ref']),
          closed: r['closed'] === true,
          assignees: JSON.parse(String(r['assignees'])) as string[],
          ...(typeof r['closing'] === 'string' ? { closing: r['closing'] } : {}),
        }),
      )
    },
    async saveSourceLink(link) {
      await rows(
        `INSERT INTO source_link (issue, ref, closed, assignees, closing) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (issue) DO UPDATE SET ref = excluded.ref, closed = excluded.closed,
         assignees = excluded.assignees, closing = excluded.closing`,
        [link.issue, link.ref, link.closed, JSON.stringify(link.assignees), link.closing ?? null],
      )
    },
    async sprints() {
      return (
        await rows(
          'SELECT id, name, goal, state, start_date, end_date, started_at, completed_at FROM sprint ORDER BY seq',
          [],
        )
      ).map((r): Sprint => ({
        id: String(r['id']),
        name: String(r['name']),
        goal: String(r['goal']),
        state: String(r['state']) as Sprint['state'],
        ...optional('startDate', r['start_date']),
        ...optional('endDate', r['end_date']),
        ...optional('startedAt', r['started_at']),
        ...optional('completedAt', r['completed_at']),
      }))
    },
    async saveSprint(s) {
      await rows(
        `INSERT INTO sprint (id, name, goal, state, start_date, end_date, started_at, completed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, goal = excluded.goal,
         state = excluded.state, start_date = excluded.start_date, end_date = excluded.end_date,
         started_at = excluded.started_at, completed_at = excluded.completed_at`,
        [
          s.id,
          s.name,
          s.goal,
          s.state,
          s.startDate ?? null,
          s.endDate ?? null,
          s.startedAt ?? null,
          s.completedAt ?? null,
        ],
      )
    },
    async itemSprints(refs) {
      if (refs.length === 0) return {}
      const found = await rows('SELECT ref, sprint FROM sprint_item WHERE ref = ANY($1)', [
        [...refs],
      ])
      return Object.fromEntries(found.map((r) => [String(r['ref']), String(r['sprint'])]))
    },
    async epics() {
      return (await rows('SELECT ref, title, issue FROM epic ORDER BY seq', [])).map((r) => ({
        ref: String(r['ref']),
        title: String(r['title']),
        ...optional('issue', r['issue']),
      }))
    },
    async saveEpic(e) {
      await rows(
        `INSERT INTO epic (ref, title, issue) VALUES ($1, $2, $3)
         ON CONFLICT (ref) DO UPDATE SET title = excluded.title, issue = excluded.issue`,
        [e.ref, e.title, e.issue ?? null],
      )
    },
    async deleteEpic(ref) {
      await rows('DELETE FROM epic_item WHERE epic = $1', [ref])
      await rows('DELETE FROM epic WHERE ref = $1', [ref])
    },
    async itemEpics(refs) {
      if (refs.length === 0) return {}
      const found = await rows('SELECT ref, epic FROM epic_item WHERE ref = ANY($1)', [[...refs]])
      return Object.fromEntries(found.map((r) => [String(r['ref']), String(r['epic'])]))
    },
    async setItemEpic(refs, epic) {
      if (refs.length === 0) return
      if (epic === undefined) await rows('DELETE FROM epic_item WHERE ref = ANY($1)', [[...refs]])
      else
        await rows(
          `INSERT INTO epic_item (ref, epic) SELECT unnest($1::text[]), $2
           ON CONFLICT (ref) DO UPDATE SET epic = excluded.epic`,
          [[...refs], epic],
        )
    },
    async itemAssignees(refs) {
      if (refs.length === 0) return {}
      const found = await rows('SELECT ref, user_id FROM item_assignee WHERE ref = ANY($1)', [
        [...refs],
      ])
      return Object.fromEntries(found.map((r) => [String(r['ref']), String(r['user_id'])]))
    },
    async setItemAssignee(ref, userId) {
      if (userId === undefined) await rows('DELETE FROM item_assignee WHERE ref = $1', [ref])
      else
        await rows(
          `INSERT INTO item_assignee (ref, user_id) VALUES ($1, $2)
           ON CONFLICT (ref) DO UPDATE SET user_id = excluded.user_id`,
          [ref, userId],
        )
    },
    async itemDueDates(refs) {
      if (refs.length === 0) return {}
      const found = await rows('SELECT ref, due_date FROM item_due WHERE ref = ANY($1)', [
        [...refs],
      ])
      return Object.fromEntries(found.map((r) => [String(r['ref']), String(r['due_date'])]))
    },
    async setItemDueDate(ref, day) {
      if (day === undefined) await rows('DELETE FROM item_due WHERE ref = $1', [ref])
      else
        await rows(
          `INSERT INTO item_due (ref, due_date) VALUES ($1, $2)
           ON CONFLICT (ref) DO UPDATE SET due_date = excluded.due_date`,
          [ref, day],
        )
    },
    async itemEstimates(refs) {
      if (refs.length === 0) return {}
      const found = await rows('SELECT ref, points FROM item_estimate WHERE ref = ANY($1)', [
        [...refs],
      ])
      return Object.fromEntries(found.map((r) => [String(r['ref']), Number(r['points'])]))
    },
    async setItemEstimate(ref, points) {
      if (points === undefined) await rows('DELETE FROM item_estimate WHERE ref = $1', [ref])
      else
        await rows(
          `INSERT INTO item_estimate (ref, points) VALUES ($1, $2)
           ON CONFLICT (ref) DO UPDATE SET points = excluded.points`,
          [ref, points],
        )
    },
    async itemCriteria(refs) {
      if (refs.length === 0) return {}
      const found = await rows('SELECT ref, body FROM item_criteria WHERE ref = ANY($1)', [
        [...refs],
      ])
      return Object.fromEntries(found.map((r) => [String(r['ref']), String(r['body'])]))
    },
    async setItemCriteria(ref, text) {
      if (text === undefined) await rows('DELETE FROM item_criteria WHERE ref = $1', [ref])
      else
        await rows(
          `INSERT INTO item_criteria (ref, body) VALUES ($1, $2)
           ON CONFLICT (ref) DO UPDATE SET body = excluded.body`,
          [ref, text],
        )
    },
    async statusHistory(refs) {
      if (refs.length === 0) return {}
      return historyOf(
        await rows('SELECT ref, status, at FROM status_change WHERE ref = ANY($1) ORDER BY seq', [
          [...refs],
        ]),
      )
    },
    async everyStatusHistory() {
      return historyOf(await rows('SELECT ref, status, at FROM status_change ORDER BY seq', []))
    },
    async addStatusChange(ref, change) {
      await rows('INSERT INTO status_change (ref, status, at) VALUES ($1, $2, $3)', [
        ref,
        change.status,
        change.at,
      ])
    },
    async setStatusHistory(ref, changes) {
      // One statement, so all or nothing.
      await rows(
        `WITH gone AS (DELETE FROM status_change WHERE ref = $1)
         INSERT INTO status_change (ref, status, at)
         SELECT $1, status, at FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS c(status, at, n)
         ORDER BY n`,
        [ref, changes.map((c) => c.status), changes.map((c) => c.at)],
      )
    },
    async roadmapPhases() {
      return (
        await rows(
          'SELECT id, epic, type, start_date, end_date FROM roadmap_phase ORDER BY seq',
          [],
        )
      ).map((r) => ({
        id: String(r['id']),
        epic: String(r['epic']),
        type: String(r['type']),
        start: String(r['start_date']),
        end: String(r['end_date']),
      }))
    },
    async savePhase(p) {
      await rows(
        `INSERT INTO roadmap_phase (id, epic, type, start_date, end_date) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET epic = excluded.epic, type = excluded.type,
         start_date = excluded.start_date, end_date = excluded.end_date`,
        [p.id, p.epic, p.type, p.start, p.end],
      )
    },
    async deletePhase(id) {
      await rows('DELETE FROM roadmap_phase WHERE id = $1', [id])
    },
    async epicPlacements() {
      return (
        await rows('SELECT epic, tag, category, position FROM roadmap_epic ORDER BY epic', [])
      ).map((r) => ({
        epic: String(r['epic']),
        ...optional('tag', r['tag']),
        ...optional('category', r['category']),
        position: Number(r['position']),
      }))
    },
    async savePlacement(p) {
      await rows(
        `INSERT INTO roadmap_epic (epic, tag, category, position) VALUES ($1, $2, $3, $4)
         ON CONFLICT (epic) DO UPDATE SET tag = excluded.tag, category = excluded.category,
         position = excluded.position`,
        [p.epic, p.tag ?? null, p.category ?? null, p.position],
      )
    },
    async forgetEpic(epic) {
      await rows('DELETE FROM roadmap_phase WHERE epic = $1', [epic])
      await rows('DELETE FROM roadmap_epic WHERE epic = $1', [epic])
    },
    async archivedItems() {
      return (
        await rows('SELECT ref, archived_at FROM archived_item ORDER BY archived_at, ref', [])
      ).map((r) => ({ ref: String(r['ref']), at: String(r['archived_at']) }))
    },
    async setArchived(refs, at) {
      if (refs.length === 0) return
      if (at === undefined) await rows('DELETE FROM archived_item WHERE ref = ANY($1)', [[...refs]])
      else
        await rows(
          `INSERT INTO archived_item (ref, archived_at) SELECT unnest($1::text[]), $2
           ON CONFLICT (ref) DO NOTHING`,
          [[...refs], at],
        )
    },
    async everySprintMove() {
      return movesByRef(await rows('SELECT ref, sprint, at FROM sprint_move ORDER BY seq', []))
    },
    async forgetItemSprint(ref) {
      await rows(
        `WITH gone AS (DELETE FROM sprint_item WHERE ref = $1)
         DELETE FROM sprint_move WHERE ref = $1`,
        [ref],
      )
    },
    // One statement each, so the move and its record are written together or not at all.
    async setItemSprint(refs, sprint, at) {
      if (refs.length === 0) return
      const moved = `INSERT INTO sprint_move (ref, sprint, at)
         SELECT m.ref, $2::text, $3 FROM unnest($1::text[]) AS m(ref)
         LEFT JOIN sprint_item i ON i.ref = m.ref WHERE i.sprint IS DISTINCT FROM $2::text`
      if (sprint === undefined)
        await rows(`WITH moved AS (${moved}) DELETE FROM sprint_item WHERE ref = ANY($1)`, [
          [...refs],
          null,
          at,
        ])
      else
        await rows(
          `WITH moved AS (${moved})
           INSERT INTO sprint_item (ref, sprint) SELECT unnest($1::text[]), $2::text
           ON CONFLICT (ref) DO UPDATE SET sprint = excluded.sprint`,
          [[...refs], sprint, at],
        )
    },
    // Each case is one statement, so two engines setting the same ref cannot both win.
    async setUnitStatus(ref, expected, next) {
      if (expected === undefined && next === undefined)
        return (await first('SELECT 1 FROM unit_status WHERE ref = $1', [ref])) === undefined
      if (expected === undefined)
        return (
          (await changed(
            `INSERT INTO unit_status (ref, status, moving_from, recorded_at) VALUES ($1, $2, $3, $4)
             ON CONFLICT (ref) DO NOTHING`,
            [ref, next?.status, next?.from ?? null, next?.at ?? null],
          )) === 1
        )
      const held = `ref = $1 AND status = $2 AND moving_from IS NOT DISTINCT FROM $3::text
        AND recorded_at IS NOT DISTINCT FROM $4::text`
      const was = [ref, expected.status, expected.from ?? null, expected.at ?? null]
      if (next === undefined)
        return (await changed(`DELETE FROM unit_status WHERE ${held}`, was)) === 1
      return (
        (await changed(
          `UPDATE unit_status SET status = $5, moving_from = $6, recorded_at = $7 WHERE ${held}`,
          [...was, next.status, next.from ?? null, next.at ?? null],
        )) === 1
      )
    },
    async createAccount(a) {
      const userId = a.userId ?? randomUUID()
      try {
        const row = await first(
          `INSERT INTO account (user_id, username, display_name, access, password_hash, external_id, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [
            userId,
            a.username,
            a.displayName,
            a.access,
            a.passwordHash ?? null,
            a.externalId ?? null,
            clock.now().toISOString(),
          ],
        )
        return toAccount(row as Row)
      } catch (e) {
        if (isUniqueViolation(e)) throw new InvalidInput(`the username ${a.username} is taken`)
        throw e
      }
    },
    getAccount: account,
    async findAccount(username) {
      const row = await first('SELECT * FROM account WHERE username = $1', [username])
      return row === undefined ? undefined : toAccount(row)
    },
    async findAccountByExternalId(externalId) {
      const row = await first('SELECT * FROM account WHERE external_id = $1', [externalId])
      return row === undefined ? undefined : toAccount(row)
    },
    async listAccounts() {
      return (await rows('SELECT * FROM account ORDER BY created_at, seq')).map(toAccount)
    },
    async updateAccount(userId, change) {
      if ((await account(userId)) === undefined) throw new NotFound(`no account ${userId}`)
      if (change.displayName !== undefined)
        await changed('UPDATE account SET display_name = $1 WHERE user_id = $2', [
          change.displayName,
          userId,
        ])
      if (change.access !== undefined)
        await changed('UPDATE account SET access = $1 WHERE user_id = $2', [change.access, userId])
      if (change.disabled !== undefined)
        await changed(
          'UPDATE account SET disabled_at = CASE WHEN $1::boolean THEN COALESCE(disabled_at, $2) END WHERE user_id = $3',
          [change.disabled, clock.now().toISOString(), userId],
        )
      if (change.externalId !== undefined)
        try {
          await changed('UPDATE account SET external_id = $1 WHERE user_id = $2', [
            change.externalId,
            userId,
          ])
        } catch (e) {
          if (isUniqueViolation(e))
            throw new InvalidInput(`another account is bound to ${change.externalId}`)
          throw e
        }
      return (await account(userId)) as Account
    },
    async passwordHash(userId) {
      const hash = (
        await first('SELECT password_hash FROM account WHERE user_id = $1', [userId])
      )?.['password_hash']
      return typeof hash === 'string' ? hash : undefined
    },
    async setPasswordHash(userId, hash) {
      await changed('UPDATE account SET password_hash = $1 WHERE user_id = $2', [hash, userId])
    },
    async deleteAccount(userId) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query('DELETE FROM session WHERE user_id = $1', [userId])
        await client.query('DELETE FROM api_token WHERE user_id = $1', [userId])
        await client.query('DELETE FROM account WHERE user_id = $1', [userId])
        await client.query('COMMIT')
      } catch (e) {
        await client.query('ROLLBACK')
        throw e
      } finally {
        client.release()
      }
    },
    async createSession(tokenHash, session) {
      await changed(
        'INSERT INTO session (token_hash, user_id, ttl, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)',
        [
          tokenHash,
          session.userId,
          session.ttl,
          session.expiresAt ?? null,
          clock.now().toISOString(),
        ],
      )
    },
    async getSession(tokenHash) {
      const row = await first('SELECT * FROM session WHERE token_hash = $1', [tokenHash])
      if (row === undefined) return undefined
      return {
        userId: String(row['user_id']),
        ttl: String(row['ttl']),
        ...optional('expiresAt', row['expires_at']),
        createdAt: String(row['created_at']),
      }
    },
    async deleteSession(tokenHash) {
      await changed('DELETE FROM session WHERE token_hash = $1', [tokenHash])
    },
    async createApiToken(tokenHash, token) {
      const row = await first(
        'INSERT INTO api_token (id, user_id, name, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
        [
          randomUUID(),
          token.userId,
          token.name,
          tokenHash,
          token.expiresAt ?? null,
          clock.now().toISOString(),
        ],
      )
      return toApiToken(row as Row)
    },
    async apiTokenByHash(tokenHash) {
      const row = await first('SELECT * FROM api_token WHERE token_hash = $1', [tokenHash])
      return row === undefined ? undefined : toApiToken(row)
    },
    async apiTokensOf(userId) {
      return (await rows('SELECT * FROM api_token WHERE user_id = $1 ORDER BY seq', [userId])).map(
        toApiToken,
      )
    },
    async deleteApiToken(id) {
      await changed('DELETE FROM api_token WHERE id = $1', [id])
    },
  }
}
