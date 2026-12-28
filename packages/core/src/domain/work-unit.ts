export type Kind = 'item' | 'task'

// Opaque tracker key, e.g. "PROJ-123". The domain never parses it.
export type Ref = string

export type Origin = 'refine' | 'splitter' | 'human'

// What the tracker groups items under, e.g. a Jira epic (D172, D184).
export interface Epic {
  ref: Ref
  title: string
  // What the tracker holds of its roadmap itself (R4), as Jira's epics do; left out by a
  // tracker that keeps none, whose roadmap lives in the store alone.
  plan?: EpicPlan
}

// An epic's span and marks as the tracker holds them, both days included as YYYY-MM-DD.
export interface EpicPlan {
  // null: the tracker has a start day for epics and this one has none; left out: it has none
  // to keep, as a Jira site without Start date.
  start?: string | null
  end?: string
  labels: string[]
  components: string[]
}

// What to write of an epic's plan: undefined leaves a field, null clears a day. Labels and
// components are added and taken off one by one, so those the roadmap does not use stay.
export interface EpicPlanChange {
  start?: string | null
  end?: string | null
  addLabels?: string[]
  removeLabels?: string[]
  addComponents?: string[]
  removeComponents?: string[]
}

export interface WorkUnit {
  ref: Ref
  kind: Kind
  // Tasks only: the item they belong to. One level, never deeper.
  parent?: Ref
  // Items only: what the tracker groups the item under, e.g. a Jira epic. Shown on the card,
  // never worked on (D172).
  epic?: Epic
  title: string
  body: string
  // Where people open it outside souzu, e.g. the Jira issue's page. Unset when it lives only
  // in souzu (sqlite, postgres).
  url?: string
  // More text the tracker keeps beside the body, each under its own name, as Jira's paragraph
  // fields (D153). One with an id can be edited by it, and is there while empty (D232); one
  // without, as an issue's comments, is only read.
  sections?: { id?: string; name: string; body: string }[]
  status: string
  // What the tracker calls the status, set only when status is the tracker's own key because
  // no station or task status is keyed to it (D153).
  statusName?: string
  // The statuses of the flow it can never be in: the tracker gives items like it a workflow
  // without them (D225). A rule that may need one leaves it alone.
  lacks?: string[]
  // Items only: the day it is due, as 2026-12-31 (D228).
  dueDate?: string
  // Items only: how big it is, in points (D236).
  estimate?: number
  // The tracker's id for the person it is assigned to, and their name. Unset when nobody is,
  // or the tracker has no assignees. On a local tracker, a souzu account (D218).
  assignee?: string
  assigneeName?: string
  // Everyone it is assigned to, where a tracker takes several, as an issue does (D158); assignee
  // is then the engine's own when it is one of them, else the first.
  assignees?: readonly string[]
  labels: string[]
  // Tasks only.
  origin?: Origin
  // Opaque; changes when title, body, an editable section or status does, not on comments or attachments.
  // An edit carries the version it started from (EditConflict).
  version: string
  // When the tracker last changed it, on the tracker's own clock. Unset by a tracker that
  // keeps no such time; only compared with another time from the same tracker.
  updatedAt?: string
}

// A task that cannot start before another one is done. Both are tasks of the same item.
export interface Dependency {
  task: Ref
  blockedBy: Ref
}
