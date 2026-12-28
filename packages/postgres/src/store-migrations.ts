// Times are ISO strings, as the Clock gives them and the store hands them back. seq keeps the
// order rows were written in, which a fake clock stamping two in the same millisecond cannot.
export const STORE_MIGRATIONS: readonly string[] = [
  // P1 (D130): the shape the sqlite store reached by W8, in one go.
  `CREATE TABLE run (
    seq                 BIGSERIAL,
    id                  TEXT PRIMARY KEY,
    target              TEXT NOT NULL,
    item                TEXT NOT NULL,
    rule                TEXT NOT NULL,
    agent               TEXT NOT NULL,
    attempt             INTEGER NOT NULL,
    workspace           TEXT NOT NULL,
    state               TEXT NOT NULL CHECK (state IN ('running','finished')),
    outcome             TEXT,
    verdict             TEXT,
    summary             TEXT,
    lease_until         TEXT NOT NULL,
    started_at          TEXT NOT NULL,
    last_activity_at    TEXT NOT NULL,
    finished_at         TEXT,
    produced_questions  INTEGER NOT NULL DEFAULT 0,
    produced_tasks      INTEGER NOT NULL DEFAULT 0,
    cancel_requested_at TEXT,
    cancel_mode         TEXT CHECK (cancel_mode IN ('soft','hard')),
    cancel_requested_by TEXT CHECK (cancel_requested_by IN ('stop','hold','moved','pause')),
    session_id          TEXT,
    from_status         TEXT,
    to_status           TEXT,
    denials             TEXT
  );
  -- invariant 1: at most one live Run per target
  CREATE UNIQUE INDEX one_live_run ON run(target) WHERE state = 'running';
  CREATE INDEX run_by_target ON run(target, started_at DESC, seq DESC);
  CREATE TABLE engine_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE account (
    seq           BIGSERIAL,
    user_id       TEXT PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE,
    display_name  TEXT NOT NULL,
    access        TEXT NOT NULL CHECK (access IN ('admin','maintainer','member')),
    password_hash TEXT,
    external_id   TEXT UNIQUE,
    disabled_at   TEXT,
    created_at    TEXT NOT NULL
  );
  CREATE TABLE session (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES account(user_id),
    ttl        TEXT NOT NULL,
    expires_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE api_token (
    seq        BIGSERIAL,
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES account(user_id),
    name       TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX api_token_by_user ON api_token(user_id);
  CREATE TABLE item_status (
    ref    TEXT PRIMARY KEY,
    status TEXT NOT NULL
  );
  -- value is the JSON text as saved, so a document reads back exactly as it was written.
  CREATE TABLE settings_version (
    doc      TEXT NOT NULL,
    version  INTEGER NOT NULL,
    value    TEXT NOT NULL,
    saved_by TEXT NOT NULL,
    saved_at TEXT NOT NULL,
    PRIMARY KEY (doc, version)
  );`,
  // D137: the agent's process group and its machine, for the next engine to end it.
  `ALTER TABLE run ADD COLUMN process_host text, ADD COLUMN process_pid integer;`,
  // D104 revisited: tasks share tracker statuses too, and a move across groups keeps where it
  // leaves until the tracker has moved it.
  `ALTER TABLE item_status RENAME TO unit_status;
  ALTER TABLE unit_status ADD COLUMN moving_from text;`,
  // D140: the tracker's time of the unit when its entry was written.
  `ALTER TABLE unit_status ADD COLUMN recorded_at text;`,
  // D154: the issues a source brought in, the item each became, and whether it was closed.
  `CREATE TABLE source_link (
    issue  text PRIMARY KEY,
    ref    text NOT NULL,
    closed boolean NOT NULL
  );`,
  // D158: who the issue is assigned to, and what a person chose to leave on it at done.
  `ALTER TABLE source_link ADD COLUMN assignees text NOT NULL DEFAULT '[]';
  ALTER TABLE source_link ADD COLUMN closing text;`,
  // D201: a local tracker's sprints, and which one each item is in; no row is the backlog.
  `CREATE TABLE sprint (
    seq          bigserial UNIQUE,
    id           text PRIMARY KEY,
    name         text NOT NULL,
    goal         text NOT NULL,
    state        text NOT NULL,
    start_date   text,
    end_date     text,
    completed_at text
  );
  CREATE TABLE sprint_item (
    ref    text PRIMARY KEY,
    sprint text NOT NULL
  );`,
  // D203: the items a person archived, and when.
  `CREATE TABLE archived_item (
    ref         text PRIMARY KEY,
    archived_at text NOT NULL
  );`,
  // D207: a local tracker's epics, and which one each item is under; no row is none.
  `CREATE TABLE epic (
    seq   bigserial UNIQUE,
    ref   text PRIMARY KEY,
    title text NOT NULL,
    issue text
  );
  CREATE TABLE epic_item (
    ref  text PRIMARY KEY,
    epic text NOT NULL
  );`,
  // D208: the roadmap's phases of each epic, and where each epic sits on it.
  `CREATE TABLE roadmap_phase (
    seq        bigserial UNIQUE,
    id         text PRIMARY KEY,
    epic       text NOT NULL,
    type       text NOT NULL,
    start_date text NOT NULL,
    end_date   text NOT NULL
  );
  CREATE TABLE roadmap_epic (
    epic     text PRIMARY KEY,
    tag      text,
    category text,
    position integer NOT NULL
  );`,
  // D218: who an item is assigned to, on a tracker without assignees; no row is nobody.
  `CREATE TABLE item_assignee (
    ref     text PRIMARY KEY,
    user_id text NOT NULL
  );`,
  // D219: the statuses each item has entered, in the order written.
  `CREATE TABLE status_change (
    seq    bigserial PRIMARY KEY,
    ref    text NOT NULL,
    status text NOT NULL,
    at     text NOT NULL
  );
  CREATE INDEX status_change_by_ref ON status_change(ref, seq);`,
  // D227: viewer joins the access levels.
  `ALTER TABLE account DROP CONSTRAINT account_access_check;
  ALTER TABLE account ADD CONSTRAINT account_access_check
    CHECK (access IN ('admin','maintainer','member','viewer'));`,
  // D228: the day an item is due, on a tracker without due dates; no row is none.
  `CREATE TABLE item_due (
    ref      text PRIMARY KEY,
    due_date text NOT NULL
  );`,
  // D232: an item's acceptance criteria, on a tracker without text fields; no row is none.
  `CREATE TABLE item_criteria (
    ref  text PRIMARY KEY,
    body text NOT NULL
  );`,
  // D235: when a sprint was started, and the moves of items between sprints, no sprint being the
  // backlog. What an open sprint already held counts as having always been there.
  `ALTER TABLE sprint ADD COLUMN started_at text;
  CREATE TABLE sprint_move (
    seq    bigserial PRIMARY KEY,
    ref    text NOT NULL,
    sprint text,
    at     text NOT NULL
  );
  CREATE INDEX sprint_move_by_ref ON sprint_move(ref);
  INSERT INTO sprint_move (ref, sprint, at)
    SELECT i.ref, i.sprint, '1970-01-01T00:00:00.000Z' FROM sprint_item i
    JOIN sprint s ON s.id = i.sprint WHERE s.state <> 'closed';`,
  // D236: how big an item is, on a tracker without estimates; no row is not estimated.
  `CREATE TABLE item_estimate (
    ref    text PRIMARY KEY,
    points double precision NOT NULL
  );`,
]
