import {
  EditConflict,
  InvalidInput,
  NotFound,
  StatusConflict,
  type Kind,
  type Origin,
  type PluginContext,
  type TrackerPort,
  type WorkUnit,
} from '@souzu/core'
import {
  ATTACHMENT_COLUMNS,
  isNumericId,
  rankNextTo,
  toAttachment,
  toComment,
  type Row,
  refFor,
} from '@souzu/store-rows'
import type pg from 'pg'

function toWorkUnit(ctx: PluginContext, row: Row): WorkUnit {
  const kind = row['kind'] as Kind
  const key = String(row['status'])
  return {
    ref: String(row['ref']),
    kind,
    ...(typeof row['parent'] === 'string' ? { parent: row['parent'] } : {}),
    title: String(row['title']),
    body: String(row['body']),
    status: ctx.statuses.fromTracker(kind, key) ?? key,
    labels: row['labels'] as string[],
    ...(typeof row['origin'] === 'string' ? { origin: row['origin'] as Origin } : {}),
    version: String(row['version']),
  }
}

// Status is stored as the tracker key from the mapping, the same way Jira holds its own status.
// Every compare-and-set is one statement: engines on other machines write the same rows.
export function createPostgresTracker(
  ctx: PluginContext,
  pool: pg.Pool,
  refPrefix: string,
): TrackerPort {
  const rows = async (sql: string, params: unknown[] = []): Promise<Row[]> =>
    (await pool.query<Row>(sql, params)).rows
  const first = async (sql: string, params: unknown[] = []): Promise<Row | undefined> =>
    (await rows(sql, params))[0]

  async function get(ref: string): Promise<WorkUnit> {
    const row = await first('SELECT * FROM work_unit WHERE ref = $1', [ref])
    if (row === undefined) throw new NotFound(`${ref} does not exist`)
    return toWorkUnit(ctx, row)
  }

  async function setLabel(ref: string, label: string, on: boolean): Promise<WorkUnit> {
    const row = await first(
      on
        ? 'UPDATE work_unit SET labels = array_append(array_remove(labels, $2), $2) WHERE ref = $1 RETURNING *'
        : 'UPDATE work_unit SET labels = array_remove(labels, $2) WHERE ref = $1 RETURNING *',
      [ref, label],
    )
    if (row === undefined) throw new NotFound(`${ref} does not exist`)
    return toWorkUnit(ctx, row)
  }

  // A sequence never hands a number out twice, so a deleted unit's ref is not reused.
  const nextRef = async (): Promise<string> =>
    `${refPrefix}-${String((await first("SELECT nextval('work_unit_number') AS n", []))?.['n'])}`

  // Removes the units with what hangs off them, in one transaction.
  async function remove(units: string[]): Promise<void> {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('DELETE FROM dependency WHERE task = ANY($1) OR blocked_by = ANY($1)', [
        units,
      ])
      await client.query('DELETE FROM comment WHERE target = ANY($1)', [units])
      await client.query('DELETE FROM attachment WHERE target = ANY($1)', [units])
      // Tasks first: they point at their item.
      await client.query("DELETE FROM work_unit WHERE ref = ANY($1) AND kind = 'task'", [units])
      await client.query('DELETE FROM work_unit WHERE ref = ANY($1)', [units])
      await client.query('COMMIT')
    } catch (e) {
      await client.query('ROLLBACK')
      throw e
    } finally {
      client.release()
    }
  }

  return {
    takesRefs: true,
    async list(kind, statuses) {
      const keys = statuses.map((s) => ctx.statuses.toTracker(kind, s))
      return (
        await rows(
          'SELECT * FROM work_unit WHERE kind = $1 AND status = ANY($2) ORDER BY rank, seq',
          [kind, keys],
        )
      ).map((r) => toWorkUnit(ctx, r))
    },
    get,
    async children(item) {
      await get(item)
      return (await rows('SELECT * FROM work_unit WHERE parent = $1 ORDER BY seq', [item])).map(
        (r) => toWorkUnit(ctx, r),
      )
    },
    async dependencies(item) {
      await get(item)
      return (
        await rows(
          `SELECT d.task, d.blocked_by FROM dependency d JOIN work_unit t ON t.ref = d.task
           WHERE t.parent = $1 ORDER BY t.seq, d.blocked_by`,
          [item],
        )
      ).map((r) => ({ task: String(r['task']), blockedBy: String(r['blocked_by']) }))
    },
    async createItem(item) {
      const now = ctx.clock.now().toISOString()
      const row = await first(
        `INSERT INTO work_unit (ref, kind, title, body, status, created_at, updated_at, rank)
         VALUES ($5, 'item', $1, $2, $3, $4, $4,
           (SELECT COALESCE(MAX(rank), 0) + 1 FROM work_unit WHERE kind = 'item')) RETURNING *`,
        [
          item.title,
          item.body,
          ctx.statuses.toTracker('item', item.status),
          now,
          await refFor(item.ref, refPrefix, nextRef),
        ],
      )
      return toWorkUnit(ctx, row as Row)
    },
    async createTask(item, task) {
      if ((await get(item)).kind !== 'item') throw new NotFound(`${item} is not an item`)
      const siblings = new Set(
        (await rows('SELECT ref FROM work_unit WHERE parent = $1', [item])).map((r) =>
          String(r['ref']),
        ),
      )
      const foreign = task.blockedBy.filter((ref) => !siblings.has(ref))
      if (foreign.length > 0)
        throw new InvalidInput(`${foreign.join(', ')} is not a task of ${item}`)
      const now = ctx.clock.now().toISOString()
      const row = (await first(
        `INSERT INTO work_unit (ref, kind, parent, title, body, status, origin, created_at, updated_at)
         VALUES ($7, 'task', $1, $2, $3, $4, $5, $6, $6) RETURNING *`,
        [
          item,
          task.title,
          task.body,
          ctx.statuses.toTracker('task', task.status),
          task.origin,
          now,
          await refFor(task.ref, refPrefix, nextRef),
        ],
      )) as Row
      for (const blocker of task.blockedBy)
        await pool.query('INSERT INTO dependency (task, blocked_by) VALUES ($1, $2)', [
          row['ref'],
          blocker,
        ])
      return toWorkUnit(ctx, row)
    },
    async transition(ref, expectedFrom, to) {
      const kind = (await get(ref)).kind
      const row = await first(
        `UPDATE work_unit SET status = $1, updated_at = $2, version = version + 1
         WHERE ref = $3 AND status = $4 RETURNING *`,
        [
          ctx.statuses.toTracker(kind, to),
          ctx.clock.now().toISOString(),
          ref,
          ctx.statuses.toTracker(kind, expectedFrom),
        ],
      )
      if (row === undefined) throw new StatusConflict(expectedFrom, await get(ref))
      return toWorkUnit(ctx, row)
    },
    // Halfway between the anchor and its neighbour on that side, past it when there is none.
    async rank(ref, place) {
      const anchorRef = 'before' in place ? place.before : place.after
      for (const r of [ref, anchorRef])
        if ((await get(r)).kind !== 'item') throw new NotFound(`${r} is not an item`)
      if (ref === anchorRef) return
      const before = 'before' in place
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        // Every item's rank, locked, so two moves at once do not land on the same spot.
        await client.query("SELECT rank FROM work_unit WHERE kind = 'item' FOR UPDATE")
        const nextTo = async (): Promise<number | undefined> => {
          const { rows: found } = await client.query<{ a: number; r: number | null }>(
            `SELECT a.rank AS a, (
               SELECT ${before ? 'MAX' : 'MIN'}(w.rank) FROM work_unit w
               WHERE w.kind = 'item' AND w.ref NOT IN ($1, $2) AND w.rank ${before ? '<=' : '>='} a.rank) AS r
             FROM work_unit a WHERE a.ref = $2`,
            [ref, anchorRef],
          )
          const { a, r } = found[0] as { a: number; r: number | null }
          return rankNextTo(a, r ?? undefined, before)
        }
        let rank = await nextTo()
        while (rank === undefined) {
          await client.query(
            `UPDATE work_unit w SET rank = r.n FROM (
               SELECT ref, ROW_NUMBER() OVER (ORDER BY rank, seq) AS n FROM work_unit WHERE kind = 'item'
             ) r WHERE w.ref = r.ref`,
          )
          rank = await nextTo()
        }
        await client.query('UPDATE work_unit SET rank = $1 WHERE ref = $2', [rank, ref])
        await client.query('COMMIT')
      } catch (e) {
        await client.query('ROLLBACK')
        throw e
      } finally {
        client.release()
      }
    },
    async updateItem(ref, expectedVersion, patch) {
      await get(ref)
      const row = /^\d+$/.test(expectedVersion)
        ? await first(
            `UPDATE work_unit SET title = COALESCE($1, title), body = COALESCE($2, body),
               updated_at = $3, version = version + 1
             WHERE ref = $4 AND version = $5 RETURNING *`,
            [
              patch.title ?? null,
              patch.body ?? null,
              ctx.clock.now().toISOString(),
              ref,
              Number(expectedVersion),
            ],
          )
        : undefined
      if (row === undefined) throw new EditConflict(await get(ref))
      return toWorkUnit(ctx, row)
    },
    async deleteTask(ref) {
      if ((await get(ref)).kind !== 'task') throw new NotFound(`${ref} is not a task`)
      await remove([ref])
    },
    async deleteItem(ref) {
      if ((await get(ref)).kind !== 'item') throw new NotFound(`${ref} is not an item`)
      const tasks = (await rows('SELECT ref FROM work_unit WHERE parent = $1', [ref])).map((r) =>
        String(r['ref']),
      )
      await remove([ref, ...tasks])
    },
    addLabel: (ref, label) => setLabel(ref, label, true),
    removeLabel: (ref, label) => setLabel(ref, label, false),
    async comments(target) {
      await get(target)
      return (await rows('SELECT * FROM comment WHERE target = $1 ORDER BY id', [target])).map(
        toComment,
      )
    },
    async addComment(comment) {
      await get(comment.target)
      const row = await first(
        `INSERT INTO comment (target, author, author_name, kind, body, created_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          comment.target,
          comment.author,
          comment.authorName ?? null,
          comment.kind,
          comment.body,
          ctx.clock.now().toISOString(),
        ],
      )
      return toComment(row as Row)
    },
    async attachments(target) {
      await get(target)
      return (
        await rows(`SELECT ${ATTACHMENT_COLUMNS} FROM attachment WHERE target = $1 ORDER BY id`, [
          target,
        ])
      ).map(toAttachment)
    },
    async addAttachment(target, attachment) {
      await get(target)
      const row = await first(
        `INSERT INTO attachment (target, filename, mime_type, size, data, created_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${ATTACHMENT_COLUMNS}`,
        [
          target,
          attachment.filename,
          attachment.mimeType,
          attachment.data.byteLength,
          Buffer.from(attachment.data),
          ctx.clock.now().toISOString(),
        ],
      )
      return toAttachment(row as Row)
    },
    async readAttachment(target, id) {
      const row = isNumericId(id)
        ? await first(
            `SELECT ${ATTACHMENT_COLUMNS}, data FROM attachment WHERE target = $1 AND id = $2`,
            [target, id],
          )
        : undefined
      if (row === undefined) throw new NotFound(`${target} has no attachment ${id}`)
      return { attachment: toAttachment(row), data: new Uint8Array(row['data'] as Buffer) }
    },
    async deleteComment(target, id) {
      const n = isNumericId(id)
        ? ((await pool.query('DELETE FROM comment WHERE target = $1 AND id = $2', [target, id]))
            .rowCount ?? 0)
        : 0
      if (n === 0) throw new NotFound(`${target} has no comment ${id}`)
    },
    async deleteAttachment(target, id) {
      const n = isNumericId(id)
        ? ((await pool.query('DELETE FROM attachment WHERE target = $1 AND id = $2', [target, id]))
            .rowCount ?? 0)
        : 0
      if (n === 0) throw new NotFound(`${target} has no attachment ${id}`)
    },
    // No assignees here, so one engine takes everyone's items and keeps the one heartbeat.
    async readHeartbeats() {
      const row = await first('SELECT engine_id, last_seen FROM tracker_heartbeat')
      return row === undefined
        ? []
        : [{ engineId: String(row['engine_id']), lastSeen: String(row['last_seen']) }]
    },
    async writeHeartbeat(beat) {
      if (beat === undefined) await pool.query('DELETE FROM tracker_heartbeat')
      else
        await pool.query(
          `INSERT INTO tracker_heartbeat (engine_id, last_seen) VALUES ($1, $2)
           ON CONFLICT (one) DO UPDATE SET engine_id = excluded.engine_id, last_seen = excluded.last_seen`,
          [beat.engineId, beat.lastSeen],
        )
    },
  }
}
