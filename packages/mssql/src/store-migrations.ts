import { KEY, SHORT, TEXT, TIME } from './columns'

// Times are ISO strings, as the Clock gives them and the store hands them back. seq keeps the
// order rows were written in, which a fake clock stamping two in the same millisecond cannot.
export const STORE_MIGRATIONS: readonly ((s: string) => string)[] = [
  // PL5 (D146): the shape the postgres store reached by D140, in one go.
  (s) => `
    CREATE TABLE ${s}.run (
      seq                 BIGINT IDENTITY NOT NULL UNIQUE,
      id                  ${SHORT} PRIMARY KEY,
      target              ${KEY} NOT NULL,
      item                ${KEY} NOT NULL,
      [rule]              ${KEY} NOT NULL,
      agent               ${KEY} NOT NULL,
      attempt             INT NOT NULL,
      workspace           ${TEXT} NOT NULL,
      state               ${SHORT} NOT NULL CHECK (state IN ('running','finished')),
      outcome             ${SHORT},
      verdict             ${SHORT},
      summary             ${TEXT},
      lease_until         ${TIME} NOT NULL,
      started_at          ${TIME} NOT NULL,
      last_activity_at    ${TIME} NOT NULL,
      finished_at         ${TIME},
      produced_questions  INT NOT NULL DEFAULT 0,
      produced_tasks      INT NOT NULL DEFAULT 0,
      cancel_requested_at ${TIME},
      cancel_mode         ${SHORT} CHECK (cancel_mode IN ('soft','hard')),
      cancel_requested_by ${SHORT} CHECK (cancel_requested_by IN ('stop','hold','moved','pause')),
      session_id          ${KEY},
      from_status         ${KEY},
      to_status           ${KEY},
      denials             ${TEXT},
      process_host        ${KEY},
      process_pid         INT
    );
    -- invariant 1: at most one live Run per target
    CREATE UNIQUE INDEX one_live_run ON ${s}.run(target) WHERE state = 'running';
    CREATE INDEX run_by_target ON ${s}.run(target, started_at DESC, seq DESC);
    CREATE TABLE ${s}.engine_state ([key] ${SHORT} PRIMARY KEY, value ${TEXT} NOT NULL);
    CREATE TABLE ${s}.account (
      seq           BIGINT IDENTITY NOT NULL UNIQUE,
      user_id       ${SHORT} PRIMARY KEY,
      username      ${KEY} NOT NULL UNIQUE,
      display_name  ${KEY} NOT NULL,
      access        ${SHORT} NOT NULL CHECK (access IN ('admin','maintainer','member')),
      password_hash ${TEXT},
      external_id   ${KEY},
      disabled_at   ${TIME},
      created_at    ${TIME} NOT NULL
    );
    -- A unique constraint lets only one NULL through here, so the index skips them.
    CREATE UNIQUE INDEX account_external_id ON ${s}.account(external_id) WHERE external_id IS NOT NULL;
    CREATE TABLE ${s}.session (
      token_hash ${SHORT} PRIMARY KEY,
      user_id    ${SHORT} NOT NULL REFERENCES ${s}.account(user_id),
      ttl        ${SHORT} NOT NULL,
      expires_at ${TIME},
      created_at ${TIME} NOT NULL
    );
    CREATE TABLE ${s}.api_token (
      seq        BIGINT IDENTITY NOT NULL UNIQUE,
      id         ${SHORT} PRIMARY KEY,
      user_id    ${SHORT} NOT NULL REFERENCES ${s}.account(user_id),
      name       ${KEY} NOT NULL,
      token_hash ${SHORT} NOT NULL UNIQUE,
      expires_at ${TIME},
      created_at ${TIME} NOT NULL
    );
    CREATE INDEX api_token_by_user ON ${s}.api_token(user_id);
    CREATE TABLE ${s}.unit_status (
      ref         ${KEY} PRIMARY KEY,
      status      ${KEY} NOT NULL,
      moving_from ${KEY},
      recorded_at ${TIME}
    );
    -- value is the JSON text as saved, so a document reads back exactly as it was written.
    CREATE TABLE ${s}.settings_version (
      doc      ${SHORT} NOT NULL,
      version  INT NOT NULL,
      value    ${TEXT} NOT NULL,
      saved_by ${KEY} NOT NULL,
      saved_at ${TIME} NOT NULL,
      PRIMARY KEY (doc, version)
    );`,
  // D154: the issues a source brought in, the item each became, and whether it was closed.
  (s) => `
    CREATE TABLE ${s}.source_link (
      issue  ${KEY} PRIMARY KEY,
      ref    ${KEY} NOT NULL,
      closed BIT NOT NULL
    );`,
  // D158: who the issue is assigned to, and what a person chose to leave on it at done.
  (s) => `
    ALTER TABLE ${s}.source_link ADD
      assignees NVARCHAR(MAX) NOT NULL CONSTRAINT source_link_assignees DEFAULT '[]',
      closing NVARCHAR(MAX) NULL;`,
  // D201: a local tracker's sprints, and which one each item is in; no row is the backlog.
  (s) => `
    CREATE TABLE ${s}.sprint (
      seq          BIGINT IDENTITY(1, 1) NOT NULL UNIQUE,
      id           ${KEY} PRIMARY KEY,
      name         ${KEY} NOT NULL,
      goal         ${TEXT} NOT NULL,
      state        ${SHORT} NOT NULL,
      start_date   ${TIME} NULL,
      end_date     ${TIME} NULL,
      completed_at ${TIME} NULL
    );
    CREATE TABLE ${s}.sprint_item (
      ref    ${KEY} PRIMARY KEY,
      sprint ${KEY} NOT NULL
    );`,
  // D203: the items a person archived, and when.
  (s) => `
    CREATE TABLE ${s}.archived_item (
      ref         ${KEY} PRIMARY KEY,
      archived_at ${TIME} NOT NULL
    );`,
  // D207: a local tracker's epics, and which one each item is under; no row is none.
  (s) => `
    CREATE TABLE ${s}.epic (
      seq   BIGINT IDENTITY(1, 1) NOT NULL UNIQUE,
      ref   ${KEY} PRIMARY KEY,
      title ${TEXT} NOT NULL,
      issue ${TEXT} NULL
    );
    CREATE TABLE ${s}.epic_item (
      ref  ${KEY} PRIMARY KEY,
      epic ${KEY} NOT NULL
    );`,
  // D208: the roadmap's phases of each epic, and where each epic sits on it.
  (s) => `
    CREATE TABLE ${s}.roadmap_phase (
      seq        BIGINT IDENTITY(1, 1) NOT NULL UNIQUE,
      id         ${KEY} PRIMARY KEY,
      epic       ${KEY} NOT NULL,
      type       ${KEY} NOT NULL,
      start_date ${SHORT} NOT NULL,
      end_date   ${SHORT} NOT NULL
    );
    CREATE TABLE ${s}.roadmap_epic (
      epic     ${KEY} PRIMARY KEY,
      tag      ${KEY} NULL,
      category ${KEY} NULL,
      position INT NOT NULL
    );`,
  // D218: who an item is assigned to, on a tracker without assignees; no row is nobody.
  (s) => `
    CREATE TABLE ${s}.item_assignee (
      ref     ${KEY} PRIMARY KEY,
      user_id ${KEY} NOT NULL
    );`,
  // D219: the statuses each item has entered, in the order written.
  (s) => `
    CREATE TABLE ${s}.status_change (
      seq    BIGINT IDENTITY(1, 1) PRIMARY KEY,
      ref    ${KEY} NOT NULL,
      status ${KEY} NOT NULL,
      at     ${TIME} NOT NULL,
      INDEX status_change_by_ref (ref, seq)
    );`,
  // D227: viewer joins the access levels. SQL Server named the old CHECK itself, the only one on
  // the table; it is turned off rather than looked up and dropped, since reading the catalog
  // here deadlocks with another migration on the same database.
  (s) => `
    ALTER TABLE ${s}.account NOCHECK CONSTRAINT ALL;
    ALTER TABLE ${s}.account ADD CONSTRAINT account_access
      CHECK (access IN ('admin','maintainer','member','viewer'));`,
  // D228: the day an item is due, on a tracker without due dates; no row is none.
  (s) => `
    CREATE TABLE ${s}.item_due (
      ref      ${KEY} PRIMARY KEY,
      due_date ${KEY} NOT NULL
    );`,
  // D232: an item's acceptance criteria, on a tracker without text fields; no row is none.
  (s) => `
    CREATE TABLE ${s}.item_criteria (
      ref  ${KEY} PRIMARY KEY,
      body nvarchar(max) NOT NULL
    );`,
  // D235: when a sprint was started, and the moves of items between sprints, no sprint being the
  // backlog. What an open sprint already held counts as having always been there.
  (s) => `
    ALTER TABLE ${s}.sprint ADD started_at ${TIME} NULL;
    CREATE TABLE ${s}.sprint_move (
      seq    BIGINT IDENTITY(1, 1) PRIMARY KEY,
      ref    ${KEY} NOT NULL,
      sprint ${KEY} NULL,
      at     ${TIME} NOT NULL,
      INDEX sprint_move_by_ref (ref)
    );
    INSERT INTO ${s}.sprint_move (ref, sprint, at)
    SELECT i.ref, i.sprint, '1970-01-01T00:00:00.000Z' FROM ${s}.sprint_item i
    JOIN ${s}.sprint p ON p.id = i.sprint WHERE p.state <> 'closed';`,
  // D236: how big an item is, on a tracker without estimates; no row is not estimated.
  (s) => `
    CREATE TABLE ${s}.item_estimate (
      ref    ${KEY} PRIMARY KEY,
      points FLOAT NOT NULL
    );`,
]
