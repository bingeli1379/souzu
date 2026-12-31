import type {
  Access,
  Account,
  ApiToken,
  CancelMode,
  CancelReason,
  EpicPlacement,
  KeptEpic,
  Outcome,
  Phase,
  Run,
  SettingsVersion,
  Sprint,
  StatusChange,
  UnitStation,
  Verdict,
} from '@souzu/core'
import { optional } from './fields'

// One row as a SQL driver hands it back, column name to value.
export type Row = Record<string, unknown>

export function toSettings(row: Row): SettingsVersion {
  return {
    version: Number(row['version']),
    value: JSON.parse(String(row['value'])),
    savedBy: String(row['saved_by']),
    savedAt: String(row['saved_at']),
  }
}

// Rows of ref, status and at, already in the order written, as each item's history.
export function historyOf(rows: readonly Row[]): Record<string, StatusChange[]> {
  const history: Record<string, StatusChange[]> = {}
  for (const r of rows)
    (history[String(r['ref'])] ??= []).push({ status: String(r['status']), at: String(r['at']) })
  return history
}

export function toRun(row: Row): Run {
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

export function toAccount(row: Row): Account {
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

export function toApiToken(row: Row): ApiToken {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    name: String(row['name']),
    ...optional('expiresAt', row['expires_at']),
    createdAt: String(row['created_at']),
  }
}

export function toUnitStation(row: Row): UnitStation {
  return {
    status: String(row['status']),
    ...optional('from', row['moving_from']),
    ...optional('at', row['recorded_at']),
  }
}

export function toSprint(row: Row): Sprint {
  return {
    id: String(row['id']),
    name: String(row['name']),
    goal: String(row['goal']),
    state: row['state'] as Sprint['state'],
    ...optional('startDate', row['start_date']),
    ...optional('endDate', row['end_date']),
    ...optional('startedAt', row['started_at']),
    ...optional('completedAt', row['completed_at']),
  }
}

export function toEpic(row: Row): KeptEpic {
  return {
    ref: String(row['ref']),
    title: String(row['title']),
    ...optional('issue', row['issue']),
  }
}

export function toPhase(row: Row): Phase {
  return {
    id: String(row['id']),
    epic: String(row['epic']),
    type: String(row['type']),
    start: String(row['start_date']),
    end: String(row['end_date']),
  }
}

export function toPlacement(row: Row): EpicPlacement {
  return {
    epic: String(row['epic']),
    ...optional('tag', row['tag']),
    ...optional('category', row['category']),
    position: Number(row['position']),
  }
}
