import {
  InvalidInput,
  NotFound,
  RunConflict,
  sameUnitStation,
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
  type Sprint,
  type StorePort,
  type UnitStation,
  type Verdict,
} from '@souzu/core'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

type Row = Record<string, unknown>

const optional = <K extends string>(key: K, value: unknown): Partial<Record<K, string>> =>
  typeof value === 'string' ? ({ [key]: value } as Record<K, string>) : {}

function toUnitStation(row: Row): UnitStation {
  const from = row['moving_from']
  const at = row['recorded_at']
  return {
    status: String(row['status']),
    ...(typeof from === 'string' ? { from } : {}),
    ...(typeof at === 'string' ? { at } : {}),
  }
}

function toSprint(row: Row): Sprint {
  return {
    id: String(row['id']),
    name: String(row['name']),
    goal: String(row['goal']),
    state: String(row['state']) as Sprint['state'],
    ...optional('startDate', row['start_date']),
    ...optional('endDate', row['end_date']),
    ...optional('completedAt', row['completed_at']),
  }
}

function toSettings(row: Row): SettingsVersion {
  return {
    version: Number(row['version']),
    value: JSON.parse(String(row['value'])),
    savedBy: String(row['saved_by']),
    savedAt: String(row['saved_at']),
  }
}

function toRun(row: Row): Run {
  return {
    id: String(row['id']),
    target: String(row['target']),
    item: String(row['item']),
    rule: String(row['rule']),
    agent: String(row['agent']),
    attempt: Number(row['attempt']),
    ...optional('from', row['from_status']),
    ...optional('to', row['to_status']),
    ...optional('sessionId', row['session_id']),
    ...(typeof row['process_host'] === 'string' && typeof row['process_pid'] === 'number'
      ? { process: { host: row['process_host'], pid: row['process_pid'] } }
      : {}),
    workspace: String(row['workspace']),
    state: row['state'] as Run['state'],
    ...(optional('outcome', row['outcome']) as { outcome?: Outcome }),
    ...(optional('verdict', row['verdict']) as { verdict?: Verdict }),
    ...optional('summary', row['summary']),
    produced: {
      questions: Number(row['produced_questions']),
      tasks: Number(row['produced_tasks']),
    },
    ...(typeof row['denials'] === 'string'
      ? { denials: JSON.parse(row['denials']) as NonNullable<Run['denials']> }
      : {}),
    ...optional('cancelRequestedAt', row['cancel_requested_at']),
    ...(optional('cancelMode', row['cancel_mode']) as { cancelMode?: CancelMode }),
    ...(optional('cancelRequestedBy', row['cancel_requested_by']) as {
      cancelRequestedBy?: CancelReason
    }),
    leaseUntil: String(row['lease_until']),
    startedAt: String(row['started_at']),
    lastActivityAt: String(row['last_activity_at']),
    ...optional('finishedAt', row['finished_at']),
  }
}

function toAccount(row: Row): Account {
  return {
    userId: String(row['user_id']),
    username: String(row['username']),
    displayName: String(row['display_name']),
    access: row['access'] as Access,
    disabled: row['disabled_at'] !== null,
    createdAt: String(row['created_at']),
    ...(typeof row['external_id'] === 'string' ? { externalId: row['external_id'] } : {}),
  }
}

function toApiToken(row: Row): ApiToken {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    name: String(row['name']),
    ...optional('expiresAt', row['expires_at']),
    createdAt: String(row['created_at']),
  }
}

// rowid breaks ties: a fake clock can start two Runs in the same millisecond.
const NEWEST_FIRST = 'ORDER BY started_at DESC, rowid DESC'

export function createSqliteStore(db: DatabaseSync, clock: Clock): StorePort {
  const later = (seconds: number): string =>
    new Date(clock.now().getTime() + seconds * 1000).toISOString()

  function account(userId: string): Account | undefined {
    const row = db.prepare('SELECT * FROM account WHERE user_id = ?').get(userId)
    return row === undefined ? undefined : toAccount(row)
  }

  function get(id: string): Run {
    const row = db.prepare('SELECT * FROM run WHERE id = ?').get(id)
    if (row === undefined) throw new NotFound(`Run ${id} does not exist`)
    return toRun(row)
  }

  return {
    async createRun(run) {
      const id = randomUUID()
      const now = clock.now().toISOString()
      try {
        db.prepare(
          `INSERT INTO run (id, target, item, rule, agent, attempt, from_status, workspace, state,
             lease_until, started_at, last_activity_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)`,
        ).run(
          id,
          run.target,
          run.item,
          run.rule,
          run.agent,
          run.attempt,
          run.from,
          run.workspace,
          later(run.leaseSeconds),
          now,
          now,
        )
      } catch (e) {
        if (e instanceof Error && e.message.includes('UNIQUE constraint failed'))
          throw new RunConflict(`${run.target} already has a live Run`)
        throw e
      }
      return get(id)
    },
    async getRun(id) {
      return get(id)
    },
    async renewLease(id, leaseSeconds) {
      db.prepare("UPDATE run SET lease_until = ? WHERE id = ? AND state = 'running'").run(
        later(leaseSeconds),
        id,
      )
    },
    async touch(id) {
      db.prepare("UPDATE run SET last_activity_at = ? WHERE id = ? AND state = 'running'").run(
        clock.now().toISOString(),
        id,
      )
    },
    async recordSession(id, sessionId) {
      db.prepare('UPDATE run SET session_id = ? WHERE id = ?').run(sessionId, id)
    },
    async recordProcess(id, host, pid) {
      db.prepare('UPDATE run SET process_host = ?, process_pid = ? WHERE id = ?').run(host, pid, id)
    },
    async recordDenials(id, denials) {
      db.prepare('UPDATE run SET denials = ? WHERE id = ?').run(JSON.stringify(denials), id)
    },
    async report(id, verdict, summary) {
      const { changes } = db
        .prepare(
          "UPDATE run SET verdict = ?, summary = ? WHERE id = ? AND state = 'running' AND verdict IS NULL",
        )
        .run(verdict, summary, id)
      if (changes === 0) {
        const run = get(id)
        throw new InvalidInput(
          run.state === 'finished' ? 'this Run is over' : 'the result was already reported',
        )
      }
    },
    async bumpProduced(id, key) {
      const column = key === 'questions' ? 'produced_questions' : 'produced_tasks'
      db.prepare(`UPDATE run SET ${column} = ${column} + 1 WHERE id = ?`).run(id)
    },
    async finishRun(id, outcome, to) {
      db.prepare(
        "UPDATE run SET state = 'finished', outcome = ?, finished_at = ?, to_status = ? WHERE id = ? AND state = 'running'",
      ).run(outcome, clock.now().toISOString(), to ?? null, id)
    },
    async requestCancel(id, mode, by) {
      db.prepare(
        `UPDATE run SET cancel_requested_at = COALESCE(cancel_requested_at, ?1),
           cancel_requested_by = CASE
             WHEN cancel_mode = 'hard' THEN cancel_requested_by
             WHEN ?2 = 'hard' THEN ?3
             ELSE COALESCE(cancel_requested_by, ?3) END,
           cancel_mode = CASE WHEN cancel_mode = 'hard' THEN 'hard' ELSE ?2 END
         WHERE id = ?4 AND state = 'running'`,
      ).run(clock.now().toISOString(), mode, by, id)
    },
    // Running is what gets written, so a new store starts paused (D114).
    async isPaused() {
      return db.prepare("SELECT 1 FROM engine_state WHERE key = 'running'").get() === undefined
    },
    async setPaused(paused) {
      if (paused) db.prepare("DELETE FROM engine_state WHERE key = 'running'").run()
      else db.prepare("INSERT OR IGNORE INTO engine_state VALUES ('running', 'true')").run()
    },
    async liveRuns() {
      return db
        .prepare(`SELECT * FROM run WHERE state = 'running' ${NEWEST_FIRST}`)
        .all()
        .map(toRun)
    },
    async runsFor(target) {
      return db.prepare(`SELECT * FROM run WHERE target = ? ${NEWEST_FIRST}`).all(target).map(toRun)
    },
    async latestRunsEndedIn(outcome) {
      return db
        .prepare(
          `SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY target ${NEWEST_FIRST}) AS n FROM run)
           WHERE n = 1 AND outcome = ?`,
        )
        .all(outcome)
        .map(toRun)
    },
    async latestSettings(doc) {
      const row = db
        .prepare('SELECT * FROM settings_version WHERE doc = ? ORDER BY version DESC LIMIT 1')
        .get(doc)
      return row === undefined ? undefined : toSettings(row)
    },
    async saveSettings(doc, expected, value, savedBy) {
      const row = db
        .prepare('SELECT MAX(version) AS v FROM settings_version WHERE doc = ?')
        .get(doc)
      const latest = typeof row?.['v'] === 'number' ? row['v'] : undefined
      if (latest !== expected)
        throw new SettingsConflict(`the ${doc} settings were saved by someone else meanwhile`)
      const saved: SettingsVersion = {
        version: (expected ?? 0) + 1,
        value,
        savedBy,
        savedAt: clock.now().toISOString(),
      }
      db.prepare('INSERT INTO settings_version VALUES (?, ?, ?, ?, ?)').run(
        doc,
        saved.version,
        JSON.stringify(value),
        savedBy,
        saved.savedAt,
      )
      return saved
    },
    async settingsHistory(doc) {
      return db
        .prepare('SELECT * FROM settings_version WHERE doc = ? ORDER BY version DESC')
        .all(doc)
        .map(toSettings)
    },
    async unitStatuses(refs) {
      if (refs.length === 0) return {}
      const rows = db
        .prepare(
          `SELECT ref, status, moving_from, recorded_at FROM unit_status WHERE ref IN (${refs.map(() => '?').join()})`,
        )
        .all(...refs)
      return Object.fromEntries(rows.map((r) => [String(r['ref']), toUnitStation(r)]))
    },
    async setUnitStatus(ref, expected, next) {
      const row = db
        .prepare('SELECT status, moving_from, recorded_at FROM unit_status WHERE ref = ?')
        .get(ref)
      if (!sameUnitStation(row === undefined ? undefined : toUnitStation(row), expected))
        return false
      if (next === undefined) db.prepare('DELETE FROM unit_status WHERE ref = ?').run(ref)
      else
        db.prepare(
          `INSERT INTO unit_status (ref, status, moving_from, recorded_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(ref) DO UPDATE SET status = excluded.status, moving_from = excluded.moving_from,
           recorded_at = excluded.recorded_at`,
        ).run(ref, next.status, next.from ?? null, next.at ?? null)
      return true
    },
    async sourceLinks() {
      return db
        .prepare('SELECT issue, ref, closed, assignees, closing FROM source_link')
        .all()
        .map((r) => ({
          issue: String(r['issue']),
          ref: String(r['ref']),
          closed: r['closed'] === 1,
          assignees: JSON.parse(String(r['assignees'])) as string[],
          ...(typeof r['closing'] === 'string' ? { closing: r['closing'] } : {}),
        }))
    },
    async saveSourceLink(link) {
      db.prepare(
        `INSERT INTO source_link (issue, ref, closed, assignees, closing) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(issue) DO UPDATE SET ref = excluded.ref, closed = excluded.closed,
         assignees = excluded.assignees, closing = excluded.closing`,
      ).run(
        link.issue,
        link.ref,
        link.closed ? 1 : 0,
        JSON.stringify(link.assignees),
        link.closing ?? null,
      )
    },
    async sprints() {
      return db
        .prepare(
          'SELECT id, name, goal, state, start_date, end_date, completed_at FROM sprint ORDER BY seq',
        )
        .all()
        .map(toSprint)
    },
    async saveSprint(s) {
      db.prepare(
        `INSERT INTO sprint (id, name, goal, state, start_date, end_date, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, goal = excluded.goal,
         state = excluded.state, start_date = excluded.start_date, end_date = excluded.end_date,
         completed_at = excluded.completed_at`,
      ).run(
        s.id,
        s.name,
        s.goal,
        s.state,
        s.startDate ?? null,
        s.endDate ?? null,
        s.completedAt ?? null,
      )
    },
    async itemSprints(refs) {
      if (refs.length === 0) return {}
      const rows = db
        .prepare(`SELECT ref, sprint FROM sprint_item WHERE ref IN (${refs.map(() => '?').join()})`)
        .all(...refs)
      return Object.fromEntries(rows.map((r) => [String(r['ref']), String(r['sprint'])]))
    },
    async epics() {
      return db
        .prepare('SELECT ref, title, issue FROM epic ORDER BY seq')
        .all()
        .map((r) => ({
          ref: String(r['ref']),
          title: String(r['title']),
          ...optional('issue', r['issue']),
        }))
    },
    async saveEpic(e) {
      db.prepare(
        `INSERT INTO epic (ref, title, issue) VALUES (?, ?, ?)
         ON CONFLICT(ref) DO UPDATE SET title = excluded.title, issue = excluded.issue`,
      ).run(e.ref, e.title, e.issue ?? null)
    },
    async deleteEpic(ref) {
      db.exec('BEGIN')
      try {
        db.prepare('DELETE FROM epic_item WHERE epic = ?').run(ref)
        db.prepare('DELETE FROM epic WHERE ref = ?').run(ref)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    async itemEpics(refs) {
      if (refs.length === 0) return {}
      const rows = db
        .prepare(`SELECT ref, epic FROM epic_item WHERE ref IN (${refs.map(() => '?').join()})`)
        .all(...refs)
      return Object.fromEntries(rows.map((r) => [String(r['ref']), String(r['epic'])]))
    },
    async setItemEpic(refs, epic) {
      const put =
        epic === undefined
          ? db.prepare('DELETE FROM epic_item WHERE ref = ?')
          : db.prepare(
              `INSERT INTO epic_item (ref, epic) VALUES (?, ?)
               ON CONFLICT(ref) DO UPDATE SET epic = excluded.epic`,
            )
      db.exec('BEGIN')
      try {
        for (const ref of refs)
          if (epic === undefined) put.run(ref)
          else put.run(ref, epic)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    async roadmapPhases() {
      return db
        .prepare('SELECT id, epic, type, start_date, end_date FROM roadmap_phase ORDER BY seq')
        .all()
        .map((r) => ({
          id: String(r['id']),
          epic: String(r['epic']),
          type: String(r['type']),
          start: String(r['start_date']),
          end: String(r['end_date']),
        }))
    },
    async savePhase(p) {
      db.prepare(
        `INSERT INTO roadmap_phase (id, epic, type, start_date, end_date) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET epic = excluded.epic, type = excluded.type,
         start_date = excluded.start_date, end_date = excluded.end_date`,
      ).run(p.id, p.epic, p.type, p.start, p.end)
    },
    async deletePhase(id) {
      db.prepare('DELETE FROM roadmap_phase WHERE id = ?').run(id)
    },
    async epicPlacements() {
      return db
        .prepare('SELECT epic, tag, category, position FROM roadmap_epic ORDER BY epic')
        .all()
        .map((r) => ({
          epic: String(r['epic']),
          ...optional('tag', r['tag']),
          ...optional('category', r['category']),
          position: Number(r['position']),
        }))
    },
    async savePlacement(p) {
      db.prepare(
        `INSERT INTO roadmap_epic (epic, tag, category, position) VALUES (?, ?, ?, ?)
         ON CONFLICT(epic) DO UPDATE SET tag = excluded.tag, category = excluded.category,
         position = excluded.position`,
      ).run(p.epic, p.tag ?? null, p.category ?? null, p.position)
    },
    async forgetEpic(epic) {
      db.exec('BEGIN')
      try {
        db.prepare('DELETE FROM roadmap_phase WHERE epic = ?').run(epic)
        db.prepare('DELETE FROM roadmap_epic WHERE epic = ?').run(epic)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    async archivedItems() {
      return db
        .prepare('SELECT ref, archived_at FROM archived_item ORDER BY archived_at, ref')
        .all()
        .map((r) => ({ ref: String(r['ref']), at: String(r['archived_at']) }))
    },
    async setArchived(refs, at) {
      const put =
        at === undefined
          ? db.prepare('DELETE FROM archived_item WHERE ref = ?')
          : db.prepare(
              'INSERT INTO archived_item (ref, archived_at) VALUES (?, ?) ON CONFLICT(ref) DO NOTHING',
            )
      db.exec('BEGIN')
      try {
        for (const ref of refs)
          if (at === undefined) put.run(ref)
          else put.run(ref, at)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    async setItemSprint(refs, sprint) {
      const put =
        sprint === undefined
          ? db.prepare('DELETE FROM sprint_item WHERE ref = ?')
          : db.prepare(
              `INSERT INTO sprint_item (ref, sprint) VALUES (?, ?)
               ON CONFLICT(ref) DO UPDATE SET sprint = excluded.sprint`,
            )
      db.exec('BEGIN')
      try {
        for (const ref of refs)
          if (sprint === undefined) put.run(ref)
          else put.run(ref, sprint)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    async createAccount(a) {
      const userId = a.userId ?? randomUUID()
      try {
        db.prepare(
          `INSERT INTO account (user_id, username, display_name, access, password_hash, external_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          userId,
          a.username,
          a.displayName,
          a.access,
          a.passwordHash ?? null,
          a.externalId ?? null,
          clock.now().toISOString(),
        )
      } catch (e) {
        if (e instanceof Error && e.message.includes('UNIQUE constraint failed'))
          throw new InvalidInput(`the username ${a.username} is taken`)
        throw e
      }
      return account(userId) as Account
    },
    async getAccount(userId) {
      return account(userId)
    },
    async findAccount(username) {
      const row = db.prepare('SELECT * FROM account WHERE username = ?').get(username)
      return row === undefined ? undefined : toAccount(row)
    },
    async findAccountByExternalId(externalId) {
      const row = db.prepare('SELECT * FROM account WHERE external_id = ?').get(externalId)
      return row === undefined ? undefined : toAccount(row)
    },
    async listAccounts() {
      return db.prepare('SELECT * FROM account ORDER BY created_at, rowid').all().map(toAccount)
    },
    async updateAccount(userId, change) {
      if (account(userId) === undefined) throw new NotFound(`no account ${userId}`)
      if (change.displayName !== undefined)
        db.prepare('UPDATE account SET display_name = ? WHERE user_id = ?').run(
          change.displayName,
          userId,
        )
      if (change.access !== undefined)
        db.prepare('UPDATE account SET access = ? WHERE user_id = ?').run(change.access, userId)
      if (change.disabled !== undefined)
        db.prepare(
          'UPDATE account SET disabled_at = CASE WHEN ? THEN COALESCE(disabled_at, ?) END WHERE user_id = ?',
        ).run(change.disabled ? 1 : 0, clock.now().toISOString(), userId)
      if (change.externalId !== undefined)
        try {
          db.prepare('UPDATE account SET external_id = ? WHERE user_id = ?').run(
            change.externalId,
            userId,
          )
        } catch (e) {
          if (e instanceof Error && e.message.includes('UNIQUE constraint failed'))
            throw new InvalidInput(`another account is bound to ${change.externalId}`)
          throw e
        }
      return account(userId) as Account
    },
    async passwordHash(userId) {
      const row = db.prepare('SELECT password_hash FROM account WHERE user_id = ?').get(userId)
      const hash = row?.['password_hash']
      return typeof hash === 'string' ? hash : undefined
    },
    async setPasswordHash(userId, hash) {
      db.prepare('UPDATE account SET password_hash = ? WHERE user_id = ?').run(hash, userId)
    },
    async deleteAccount(userId) {
      db.exec('BEGIN')
      try {
        db.prepare('DELETE FROM session WHERE user_id = ?').run(userId)
        db.prepare('DELETE FROM api_token WHERE user_id = ?').run(userId)
        db.prepare('DELETE FROM account WHERE user_id = ?').run(userId)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    async createSession(tokenHash, session) {
      db.prepare(
        'INSERT INTO session (token_hash, user_id, ttl, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run(
        tokenHash,
        session.userId,
        session.ttl,
        session.expiresAt ?? null,
        clock.now().toISOString(),
      )
    },
    async getSession(tokenHash) {
      const row = db.prepare('SELECT * FROM session WHERE token_hash = ?').get(tokenHash)
      if (row === undefined) return undefined
      return {
        userId: String(row['user_id']),
        ttl: String(row['ttl']),
        ...optional('expiresAt', row['expires_at']),
        createdAt: String(row['created_at']),
      }
    },
    async deleteSession(tokenHash) {
      db.prepare('DELETE FROM session WHERE token_hash = ?').run(tokenHash)
    },
    async createApiToken(tokenHash, token) {
      const id = randomUUID()
      db.prepare(
        'INSERT INTO api_token (id, user_id, name, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(
        id,
        token.userId,
        token.name,
        tokenHash,
        token.expiresAt ?? null,
        clock.now().toISOString(),
      )
      return toApiToken(db.prepare('SELECT * FROM api_token WHERE id = ?').get(id) as Row)
    },
    async apiTokenByHash(tokenHash) {
      const row = db.prepare('SELECT * FROM api_token WHERE token_hash = ?').get(tokenHash)
      return row === undefined ? undefined : toApiToken(row)
    },
    async apiTokensOf(userId) {
      return db
        .prepare('SELECT * FROM api_token WHERE user_id = ? ORDER BY rowid')
        .all(userId)
        .map(toApiToken)
    },
    async deleteApiToken(id) {
      db.prepare('DELETE FROM api_token WHERE id = ?').run(id)
    },
  }
}
