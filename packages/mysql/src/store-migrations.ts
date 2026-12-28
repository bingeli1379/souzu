const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin'

// Times are ISO strings, as the Clock gives them and the store hands them back. seq keeps the
// order rows were written in, which a fake clock stamping two in the same millisecond cannot.
export const STORE_MIGRATIONS: readonly (readonly string[])[] = [
  // PL4 (D146): the shape the postgres store reached by D140, in one go.
  [
    `CREATE TABLE run (
      seq                 BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
      id                  VARCHAR(64) PRIMARY KEY,
      target              VARCHAR(255) NOT NULL,
      item                VARCHAR(255) NOT NULL,
      rule                VARCHAR(255) NOT NULL,
      agent               VARCHAR(255) NOT NULL,
      attempt             INT NOT NULL,
      workspace           TEXT NOT NULL,
      state               VARCHAR(16) NOT NULL CHECK (state IN ('running','finished')),
      outcome             VARCHAR(64),
      verdict             VARCHAR(64),
      summary             MEDIUMTEXT,
      lease_until         VARCHAR(32) NOT NULL,
      started_at          VARCHAR(32) NOT NULL,
      last_activity_at    VARCHAR(32) NOT NULL,
      finished_at         VARCHAR(32),
      produced_questions  INT NOT NULL DEFAULT 0,
      produced_tasks      INT NOT NULL DEFAULT 0,
      cancel_requested_at VARCHAR(32),
      cancel_mode         VARCHAR(8) CHECK (cancel_mode IN ('soft','hard')),
      cancel_requested_by VARCHAR(8) CHECK (cancel_requested_by IN ('stop','hold','moved','pause')),
      session_id          VARCHAR(255),
      from_status         VARCHAR(255),
      to_status           VARCHAR(255),
      denials             MEDIUMTEXT,
      process_host        VARCHAR(255),
      process_pid         INT,
      -- invariant 1: at most one live Run per target. No partial indexes here, so a column that
      -- is the target while running and NULL after, which a unique index lets repeat.
      live_target         VARCHAR(255) AS (CASE WHEN state = 'running' THEN target END) STORED,
      UNIQUE KEY one_live_run (live_target),
      KEY run_by_target (target, started_at, seq)
    ) ${TABLE}`,
    `CREATE TABLE engine_state (\`key\` VARCHAR(64) PRIMARY KEY, value TEXT NOT NULL) ${TABLE}`,
    `CREATE TABLE account (
      seq           BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
      user_id       VARCHAR(64) PRIMARY KEY,
      username      VARCHAR(255) NOT NULL UNIQUE,
      display_name  VARCHAR(255) NOT NULL,
      access        VARCHAR(16) NOT NULL CHECK (access IN ('admin','maintainer','member')),
      password_hash TEXT,
      external_id   VARCHAR(255) UNIQUE,
      disabled_at   VARCHAR(32),
      created_at    VARCHAR(32) NOT NULL
    ) ${TABLE}`,
    `CREATE TABLE session (
      token_hash VARCHAR(128) PRIMARY KEY,
      user_id    VARCHAR(64) NOT NULL,
      ttl        VARCHAR(32) NOT NULL,
      expires_at VARCHAR(32),
      created_at VARCHAR(32) NOT NULL,
      FOREIGN KEY (user_id) REFERENCES account(user_id)
    ) ${TABLE}`,
    `CREATE TABLE api_token (
      seq        BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
      id         VARCHAR(64) PRIMARY KEY,
      user_id    VARCHAR(64) NOT NULL,
      name       VARCHAR(255) NOT NULL,
      token_hash VARCHAR(128) NOT NULL UNIQUE,
      expires_at VARCHAR(32),
      created_at VARCHAR(32) NOT NULL,
      KEY api_token_by_user (user_id),
      FOREIGN KEY (user_id) REFERENCES account(user_id)
    ) ${TABLE}`,
    `CREATE TABLE unit_status (
      ref         VARCHAR(255) PRIMARY KEY,
      status      VARCHAR(255) NOT NULL,
      moving_from VARCHAR(255),
      recorded_at VARCHAR(32)
    ) ${TABLE}`,
    // value is the JSON text as saved, so a document reads back exactly as it was written.
    `CREATE TABLE settings_version (
      doc      VARCHAR(64) NOT NULL,
      version  INT NOT NULL,
      value    LONGTEXT NOT NULL,
      saved_by VARCHAR(255) NOT NULL,
      saved_at VARCHAR(32) NOT NULL,
      PRIMARY KEY (doc, version)
    ) ${TABLE}`,
  ],
  // D154: the issues a source brought in, the item each became, and whether it was closed.
  [
    `CREATE TABLE source_link (
      issue  VARCHAR(255) PRIMARY KEY,
      ref    VARCHAR(255) NOT NULL,
      closed BOOLEAN NOT NULL
    ) ${TABLE}`,
  ],
  // D158: who the issue is assigned to, and what a person chose to leave on it at done.
  [
    `ALTER TABLE source_link ADD COLUMN assignees TEXT NOT NULL`,
    `UPDATE source_link SET assignees = '[]'`,
    `ALTER TABLE source_link ADD COLUMN closing TEXT`,
  ],
  // D201: a local tracker's sprints, and which one each item is in; no row is the backlog.
  [
    `CREATE TABLE sprint (
      seq          BIGINT AUTO_INCREMENT PRIMARY KEY,
      id           VARCHAR(255) NOT NULL UNIQUE,
      name         VARCHAR(255) NOT NULL,
      goal         TEXT NOT NULL,
      state        VARCHAR(16) NOT NULL,
      start_date   VARCHAR(32),
      end_date     VARCHAR(32),
      completed_at VARCHAR(32)
    ) ${TABLE}`,
    `CREATE TABLE sprint_item (
      ref    VARCHAR(255) PRIMARY KEY,
      sprint VARCHAR(255) NOT NULL
    ) ${TABLE}`,
  ],
  // D203: the items a person archived, and when.
  [
    `CREATE TABLE archived_item (
      ref         VARCHAR(255) PRIMARY KEY,
      archived_at VARCHAR(32) NOT NULL
    ) ${TABLE}`,
  ],
  // D207: a local tracker's epics, and which one each item is under; no row is none.
  [
    `CREATE TABLE epic (
      seq   BIGINT AUTO_INCREMENT PRIMARY KEY,
      ref   VARCHAR(255) NOT NULL UNIQUE,
      title TEXT NOT NULL,
      issue VARCHAR(512)
    ) ${TABLE}`,
    `CREATE TABLE epic_item (
      ref  VARCHAR(255) PRIMARY KEY,
      epic VARCHAR(255) NOT NULL
    ) ${TABLE}`,
  ],
  // D208: the roadmap's phases of each epic, and where each epic sits on it.
  [
    `CREATE TABLE roadmap_phase (
      seq        BIGINT AUTO_INCREMENT PRIMARY KEY,
      id         VARCHAR(255) NOT NULL UNIQUE,
      epic       VARCHAR(255) NOT NULL,
      type       VARCHAR(255) NOT NULL,
      start_date VARCHAR(10) NOT NULL,
      end_date   VARCHAR(10) NOT NULL
    ) ${TABLE}`,
    `CREATE TABLE roadmap_epic (
      epic     VARCHAR(255) PRIMARY KEY,
      tag      VARCHAR(255),
      category VARCHAR(255),
      position INT NOT NULL
    ) ${TABLE}`,
  ],
  // D218: who an item is assigned to, on a tracker without assignees; no row is nobody.
  [
    `CREATE TABLE item_assignee (
      ref     VARCHAR(255) PRIMARY KEY,
      user_id VARCHAR(255) NOT NULL
    ) ${TABLE}`,
  ],
  // D219: the statuses each item has entered, in the order written.
  [
    `CREATE TABLE status_change (
      seq    BIGINT AUTO_INCREMENT PRIMARY KEY,
      ref    VARCHAR(255) NOT NULL,
      status VARCHAR(255) NOT NULL,
      at     VARCHAR(32) NOT NULL,
      INDEX status_change_by_ref (ref, seq)
    ) ${TABLE}`,
  ],
  // D227: viewer joins the access levels. MySQL named the first CHECK of the table itself.
  [
    `ALTER TABLE account DROP CHECK account_chk_1`,
    `ALTER TABLE account ADD CONSTRAINT account_access
      CHECK (access IN ('admin','maintainer','member','viewer'))`,
  ],
  // D228: the day an item is due, on a tracker without due dates; no row is none.
  [
    `CREATE TABLE item_due (
      ref      VARCHAR(255) PRIMARY KEY,
      due_date VARCHAR(10) NOT NULL
    ) ${TABLE}`,
  ],
  // D232: an item's acceptance criteria, on a tracker without text fields; no row is none.
  [
    `CREATE TABLE item_criteria (
      ref  VARCHAR(255) PRIMARY KEY,
      body MEDIUMTEXT NOT NULL
    ) ${TABLE}`,
  ],
  // D235: when a sprint was started, and the moves of items between sprints, no sprint being the
  // backlog. What an open sprint already held counts as having always been there.
  [
    `ALTER TABLE sprint ADD COLUMN started_at VARCHAR(32)`,
    `CREATE TABLE sprint_move (
      seq    BIGINT AUTO_INCREMENT PRIMARY KEY,
      ref    VARCHAR(255) NOT NULL,
      sprint VARCHAR(255),
      at     VARCHAR(32) NOT NULL,
      INDEX sprint_move_by_ref (ref)
    ) ${TABLE}`,
    `INSERT INTO sprint_move (ref, sprint, at)
    SELECT i.ref, i.sprint, '1970-01-01T00:00:00.000Z' FROM sprint_item i
    JOIN sprint s ON s.id = i.sprint WHERE s.state <> 'closed'`,
  ],
  // D236: how big an item is, on a tracker without estimates; no row is not estimated.
  [
    `CREATE TABLE item_estimate (
      ref    VARCHAR(255) PRIMARY KEY,
      points DOUBLE NOT NULL
    ) ${TABLE}`,
  ],
]
