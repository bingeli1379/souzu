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
  rankNextTo,
  toAttachment,
  toComment,
  type Row,
  refFor,
} from '@souzu/store-rows'
import type { DatabaseSync } from 'node:sqlite'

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
    labels: JSON.parse(String(row['labels'])) as string[],
    ...(typeof row['origin'] === 'string' ? { origin: row['origin'] as Origin } : {}),
    version: String(row['version']),
  }
}

// Status is stored as the tracker key from the mapping, the same way Jira holds its own status.
export function createSqliteTracker(
  ctx: PluginContext,
  db: DatabaseSync,
  refPrefix: string,
): TrackerPort {
  function get(ref: string): WorkUnit {
    const row = db.prepare('SELECT * FROM work_unit WHERE ref = ?').get(ref)
    if (row === undefined) throw new NotFound(`${ref} does not exist`)
    return toWorkUnit(ctx, row)
  }

  // Synchronous from read to write, so nothing else in this process lands in between.
  function setLabel(ref: string, label: string, on: boolean): WorkUnit {
    const labels = get(ref).labels.filter((l) => l !== label)
    if (on) labels.push(label)
    db.prepare('UPDATE work_unit SET labels = ? WHERE ref = ?').run(JSON.stringify(labels), ref)
    return get(ref)
  }

  // One statement, so two creates cannot get the same number.
  function nextRef(): string {
    const row = db.prepare('UPDATE ref_counter SET last = last + 1 RETURNING last').get()
    if (row === undefined) throw new Error('ref_counter has no row')
    return `${refPrefix}-${String(row['last'])}`
  }

  return {
    takesRefs: true,
    list(kind, statuses) {
      const keys = statuses.map((s) => ctx.statuses.toTracker(kind, s))
      const rows = db
        .prepare(
          `SELECT * FROM work_unit WHERE kind = ? AND status IN (${keys.map(() => '?').join(', ')}) ORDER BY rank, rowid`,
        )
        .all(kind, ...keys)
      return Promise.resolve(rows.map((r) => toWorkUnit(ctx, r)))
    },
    // async so a throw becomes a rejection, like every other tracker.
    async get(ref) {
      return get(ref)
    },
    async children(item) {
      get(item)
      return db
        .prepare('SELECT * FROM work_unit WHERE parent = ? ORDER BY rowid')
        .all(item)
        .map((r) => toWorkUnit(ctx, r))
    },
    async dependencies(item) {
      get(item)
      return db
        .prepare(
          `SELECT d.task, d.blocked_by FROM dependency d JOIN work_unit t ON t.ref = d.task
           WHERE t.parent = ? ORDER BY t.rowid, d.blocked_by`,
        )
        .all(item)
        .map((r) => ({ task: String(r['task']), blockedBy: String(r['blocked_by']) }))
    },
    // async so a refused ref becomes a rejection, like every other tracker.
    async createItem(item) {
      const now = ctx.clock.now().toISOString()
      const row = db
        .prepare(
          `INSERT INTO work_unit (ref, kind, title, body, status, created_at, updated_at, rank)
           VALUES (?, 'item', ?, ?, ?, ?, ?,
             (SELECT COALESCE(MAX(rank), 0) + 1 FROM work_unit WHERE kind = 'item')) RETURNING *`,
        )
        .get(
          refFor(item.ref, refPrefix, nextRef),
          item.title,
          item.body,
          ctx.statuses.toTracker('item', item.status),
          now,
          now,
        )
      if (row === undefined) throw new Error('insert returned no row')
      return toWorkUnit(ctx, row)
    },
    async createTask(item, task) {
      if (get(item).kind !== 'item') throw new NotFound(`${item} is not an item`)
      const siblings = new Set(
        db
          .prepare('SELECT ref FROM work_unit WHERE parent = ?')
          .all(item)
          .map((r) => String(r['ref'])),
      )
      const foreign = task.blockedBy.filter((ref) => !siblings.has(ref))
      if (foreign.length > 0)
        throw new InvalidInput(`${foreign.join(', ')} is not a task of ${item}`)
      const now = ctx.clock.now().toISOString()
      const row = db
        .prepare(
          `INSERT INTO work_unit (ref, kind, parent, title, body, status, origin, created_at, updated_at)
           VALUES (?, 'task', ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
        )
        .get(
          refFor(task.ref, refPrefix, nextRef),
          item,
          task.title,
          task.body,
          ctx.statuses.toTracker('task', task.status),
          task.origin,
          now,
          now,
        )
      if (row === undefined) throw new Error('insert returned no row')
      const insert = db.prepare('INSERT INTO dependency (task, blocked_by) VALUES (?, ?)')
      for (const blocker of task.blockedBy) insert.run(row['ref'] as string, blocker)
      return toWorkUnit(ctx, row)
    },
    async transition(ref, expectedFrom, to) {
      const kind = get(ref).kind
      // The status check is in the same statement as the write, so this is a real
      // compare-and-set: a concurrent move makes this one update nothing.
      const row = db
        .prepare(
          `UPDATE work_unit SET status = ?, updated_at = ?, version = version + 1
           WHERE ref = ? AND status = ? RETURNING *`,
        )
        .get(
          ctx.statuses.toTracker(kind, to),
          ctx.clock.now().toISOString(),
          ref,
          ctx.statuses.toTracker(kind, expectedFrom),
        )
      if (row === undefined) throw new StatusConflict(expectedFrom, get(ref))
      return toWorkUnit(ctx, row)
    },
    // Halfway between the anchor and its neighbour on that side, past it when there is none.
    async rank(ref, place) {
      const anchorRef = 'before' in place ? place.before : place.after
      for (const r of [ref, anchorRef])
        if (get(r).kind !== 'item') throw new NotFound(`${r} is not an item`)
      if (ref === anchorRef) return
      const before = 'before' in place
      const nextTo = (): number | undefined => {
        const anchor = (
          db.prepare('SELECT rank FROM work_unit WHERE ref = ?').get(anchorRef) as { rank: number }
        ).rank
        const neighbour = db
          .prepare(
            before
              ? "SELECT MAX(rank) AS r FROM work_unit WHERE kind = 'item' AND rank <= ? AND ref NOT IN (?, ?)"
              : "SELECT MIN(rank) AS r FROM work_unit WHERE kind = 'item' AND rank >= ? AND ref NOT IN (?, ?)",
          )
          .get(anchor, ref, anchorRef) as { r: number | null }
        return rankNextTo(anchor, neighbour.r ?? undefined, before)
      }
      // IMMEDIATE takes the write lock before the reads, so another engine on the same file
      // cannot rank in between.
      db.exec('BEGIN IMMEDIATE')
      try {
        let rank = nextTo()
        while (rank === undefined) {
          db.exec(
            `UPDATE work_unit SET rank = r.n FROM (
               SELECT ref, ROW_NUMBER() OVER (ORDER BY rank, rowid) AS n FROM work_unit WHERE kind = 'item'
             ) r WHERE work_unit.ref = r.ref`,
          )
          rank = nextTo()
        }
        db.prepare('UPDATE work_unit SET rank = ? WHERE ref = ?').run(rank, ref)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    async updateItem(ref, expectedVersion, patch) {
      get(ref)
      // Same compare-and-set as transition: the version check is in the write itself.
      const row = db
        .prepare(
          `UPDATE work_unit SET title = COALESCE(?, title), body = COALESCE(?, body),
             updated_at = ?, version = version + 1
           WHERE ref = ? AND version = ? RETURNING *`,
        )
        .get(
          patch.title ?? null,
          patch.body ?? null,
          ctx.clock.now().toISOString(),
          ref,
          Number(expectedVersion),
        )
      if (row === undefined) throw new EditConflict(get(ref))
      return toWorkUnit(ctx, row)
    },
    async deleteTask(ref) {
      if (get(ref).kind !== 'task') throw new NotFound(`${ref} is not a task`)
      db.exec('BEGIN')
      try {
        db.prepare('DELETE FROM dependency WHERE task = ? OR blocked_by = ?').run(ref, ref)
        db.prepare('DELETE FROM comment WHERE target = ?').run(ref)
        db.prepare('DELETE FROM attachment WHERE target = ?').run(ref)
        db.prepare('DELETE FROM work_unit WHERE ref = ?').run(ref)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    async deleteItem(ref) {
      if (get(ref).kind !== 'item') throw new NotFound(`${ref} is not an item`)
      const units = [
        ref,
        ...db
          .prepare('SELECT ref FROM work_unit WHERE parent = ?')
          .all(ref)
          .map((r) => String(r['ref'])),
      ]
      db.exec('BEGIN')
      try {
        for (const unit of units) {
          db.prepare('DELETE FROM dependency WHERE task = ? OR blocked_by = ?').run(unit, unit)
          db.prepare('DELETE FROM comment WHERE target = ?').run(unit)
          db.prepare('DELETE FROM attachment WHERE target = ?').run(unit)
        }
        db.prepare('DELETE FROM work_unit WHERE parent = ?').run(ref)
        db.prepare('DELETE FROM work_unit WHERE ref = ?').run(ref)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    async addLabel(ref, label) {
      return setLabel(ref, label, true)
    },
    async removeLabel(ref, label) {
      return setLabel(ref, label, false)
    },
    async comments(target) {
      get(target)
      return db
        .prepare('SELECT * FROM comment WHERE target = ? ORDER BY id')
        .all(target)
        .map(toComment)
    },
    async addComment(comment) {
      get(comment.target)
      const row = db
        .prepare(
          `INSERT INTO comment (target, author, author_name, kind, body, created_at)
           VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
        )
        .get(
          comment.target,
          comment.author,
          comment.authorName ?? null,
          comment.kind,
          comment.body,
          ctx.clock.now().toISOString(),
        )
      if (row === undefined) throw new Error('insert returned no row')
      return toComment(row)
    },
    async attachments(target) {
      get(target)
      return db
        .prepare(`SELECT ${ATTACHMENT_COLUMNS} FROM attachment WHERE target = ? ORDER BY id`)
        .all(target)
        .map(toAttachment)
    },
    async addAttachment(target, attachment) {
      get(target)
      const row = db
        .prepare(
          `INSERT INTO attachment (target, filename, mime_type, size, data, created_at)
           VALUES (?, ?, ?, ?, ?, ?) RETURNING ${ATTACHMENT_COLUMNS}`,
        )
        .get(
          target,
          attachment.filename,
          attachment.mimeType,
          attachment.data.byteLength,
          attachment.data,
          ctx.clock.now().toISOString(),
        )
      if (row === undefined) throw new Error('insert returned no row')
      return toAttachment(row)
    },
    async readAttachment(target, id) {
      const row = db
        .prepare(`SELECT ${ATTACHMENT_COLUMNS}, data FROM attachment WHERE target = ? AND id = ?`)
        .get(target, Number(id))
      if (row === undefined) throw new NotFound(`${target} has no attachment ${id}`)
      return { attachment: toAttachment(row), data: new Uint8Array(row['data'] as Uint8Array) }
    },
    async deleteComment(target, id) {
      const { changes } = db
        .prepare('DELETE FROM comment WHERE target = ? AND id = ?')
        .run(target, Number(id))
      if (changes === 0) throw new NotFound(`${target} has no comment ${id}`)
    },
    async deleteAttachment(target, id) {
      const { changes } = db
        .prepare('DELETE FROM attachment WHERE target = ? AND id = ?')
        .run(target, Number(id))
      if (changes === 0) throw new NotFound(`${target} has no attachment ${id}`)
    },
  }
}
