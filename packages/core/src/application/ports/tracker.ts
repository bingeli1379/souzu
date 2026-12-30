import type { Attachment } from '../../domain/attachment'
import type { Comment, CommentAuthor, CommentKind } from '../../domain/comment'
import type { Sprint, SprintGroup, SprintPatch } from '../../domain/sprint'
import type { SprintMove } from '../../domain/sprint-report'
import type { Transition } from '../../domain/transition'
import type {
  Dependency,
  Epic,
  EpicPlanChange,
  Kind,
  Origin,
  Ref,
  WorkUnit,
} from '../../domain/work-unit'
import type { DoctorFinding } from './doctor'

export interface NewItem {
  title: string
  body: string
  status: string
  // The ref it already has elsewhere, e.g. in Jira (D229); left out, the tracker gives one.
  // Only on a tracker with takesRefs.
  ref?: Ref
  // Into the backlog from the first moment (D201): put on the board and moved off again, an
  // agent could take it in between. core places it on a tracker without sprints of its own;
  // one with its own may leave this out, as the item is moved there after.
  backlog?: true
}

export interface NewTask {
  title: string
  body: string
  status: string
  origin: Origin
  // Tasks of the same item this one waits for.
  blockedBy: Ref[]
  // As on NewItem.
  ref?: Ref
}

export interface ItemPatch {
  title?: string
  body?: string
  // Editable sections of the unit by their id (D232); an empty one is cleared.
  sections?: Record<string, string>
}

export interface NewComment {
  target: Ref
  author: CommentAuthor
  // The signed-in person behind a human comment; the tracker reads it back as authorName.
  authorName?: string
  kind: CommentKind
  body: string
}

export interface NewAttachment {
  filename: string
  mimeType: string
  data: Uint8Array
}

export type RankPlace = { before: Ref } | { after: Ref }

// A status the tracker itself holds, that a station or task status can be keyed to.
export interface TrackerStatus {
  key: string
  name: string
  // The column of the tracker's own board it sits in, which is what people there know it by;
  // left out when it sits in none, or the tracker has no board.
  column?: string
  // Other names it goes by, e.g. the one before the tracker translated it (D224).
  aliases?: string[]
  // The kinds of item that can never be in it, by name, when the tracker gives some a workflow
  // of their own (D225).
  missingOn?: string[]
}

// The engine running rules on the project, written every poll round (D66).
export interface Heartbeat {
  // The same across restarts of one engine: its machine and data dir.
  engineId: string
  lastSeen: string
  // Whose items it takes, as the tracker's assignee; unset: everyone's (D133).
  assignee?: string
}

// A station as pushed to the tracker's own statuses (D135): key when it has one already.
// A station (kind item) or a task status (kind task) to give a status of the tracker's own.
export interface StationToPush {
  kind: Kind
  id: string
  name: string
  key?: string
  category: 'todo' | 'in-progress' | 'done'
}

// What pushing does, or did: the statuses added, one per name, keyed once they exist; the key
// every station and task status ends up with, ones matched by name included, so the flow can
// take them all; the tracker's statuses nothing has, which stay; whether its board shows the
// stations in order.
export interface StatusPush {
  added: { name: string; key?: string }[]
  keys: { kind: Kind; id: string; key: string }[]
  left: TrackerStatus[]
  // Unset on a preview.
  ordered?: boolean
}

// Someone an item can be assigned to.
export interface Person {
  id: string
  name: string
  // A picture of them a browser can load without signing in to the tracker.
  avatar?: string
}

// Each call takes effect on its own; there is no transaction across calls (D47).
export interface TrackerPort {
  // May lag behind writes by a few seconds: Jira serves it from a search index.
  // Callers that just wrote must use what the write returned, not re-list.
  // Every unit in any of the statuses, in one query: Jira rate-limits per call. Items come in
  // rank order, a new one last (D115).
  list(kind: Kind, statuses: readonly string[]): Promise<WorkUnit[]>
  // Throws NotFound when the tracker has no such unit, with `foreign` set when it has one that
  // is not souzu's (another project, a type souzu does not take).
  get(ref: Ref): Promise<WorkUnit>
  // Whether the item is among those list would show, for a tracker that shows only part of
  // what get reaches, as Jira only the sprints under way (D140). While no part is under way,
  // every item counts: a sprint just ended is not a person taking the item off. Left out by a
  // tracker whose list shows everything get reaches.
  inScope?(item: Ref): Promise<boolean>
  // The item's tasks, oldest first. Unlike list, sees a task the moment it is created: a
  // verdict is checked against it right after the agent made it.
  children(item: Ref): Promise<WorkUnit[]>
  // Between the item's tasks. Same freshness as children.
  dependencies(item: Ref): Promise<Dependency[]>
  createItem(item: NewItem): Promise<WorkUnit>
  // New units can bring a ref of their own; InvalidInput when it is one the tracker might give
  // out itself. Left out by a tracker that numbers everything, as Jira does.
  readonly takesRefs?: true
  // Throws NotFound when item is not an item, InvalidInput when a blockedBy ref is not one
  // of its tasks. The task and its dependencies are separate writes (D47).
  createTask(item: Ref, task: NewTask): Promise<WorkUnit>
  // Compare-and-set: throws StatusConflict when the unit is not in expectedFrom, NotFound
  // when it does not exist. Returns the unit after the move.
  transition(ref: Ref, expectedFrom: string, to: string): Promise<WorkUnit>
  // Puts the item just before or just after another one in the rank list (D115). Leaves the
  // version alone. Throws NotFound when either is not an item.
  rank(ref: Ref, place: RankPlace): Promise<void>
  // Throws EditConflict when the unit is no longer at expectedVersion. Fields left out
  // of the patch are not written at all. Throws InvalidInput for a section it does not have.
  updateItem(ref: Ref, expectedVersion: string, patch: ItemPatch): Promise<WorkUnit>
  // Removes the task with its dependencies either way, comments and attachments; a task that
  // waited for it no longer does. Its ref is never handed out again. Throws NotFound when ref
  // is not a task.
  deleteTask(ref: Ref): Promise<void>
  // Removes the item with all its tasks, as deleteTask would each, and its own comments and
  // attachments. Throws NotFound when ref is not an item.
  deleteItem(ref: Ref): Promise<void>
  // Adding a label the unit has, or removing one it lacks, changes nothing; neither touches
  // the version. Only that one label is written, so a label someone else set meanwhile stays.
  // Throws NotFound when ref does not exist. Returns the unit after the change.
  addLabel(ref: Ref, label: string): Promise<WorkUnit>
  removeLabel(ref: Ref, label: string): Promise<WorkUnit>
  // Oldest first.
  comments(target: Ref): Promise<Comment[]>
  addComment(comment: NewComment): Promise<Comment>
  // Throws NotFound when the id is not a comment of target. Does not touch the version.
  deleteComment(target: Ref, id: string): Promise<void>
  attachments(target: Ref): Promise<Attachment[]>
  addAttachment(target: Ref, attachment: NewAttachment): Promise<Attachment>
  // Throws NotFound when the id is not an attachment of target.
  readAttachment(target: Ref, id: string): Promise<{ attachment: Attachment; data: Uint8Array }>
  // Throws NotFound when the id is not an attachment of target. Does not touch the version.
  deleteAttachment(target: Ref, id: string): Promise<void>
  // Adds a status, with a transition from anywhere, for each station the tracker lacks, then
  // puts its board's columns in the stations' order (D135). preview changes nothing. Left out
  // by a tracker whose statuses are its stations, as sqlite.
  pushStatuses?(stations: readonly StationToPush[], preview: boolean): Promise<StatusPush>
  // Items in a status no station is keyed to, with the tracker's own key as their status
  // (D134). Left out by a tracker that takes any key, as sqlite does.
  listUnkeyed?(): Promise<WorkUnit[]>
  // When the unit's status last changed, on the tracker's own clock as updatedAt is; undefined
  // when it never did. Left out by a tracker whose units have no updatedAt (D140).
  lastStatusChange?(ref: Ref): Promise<string | undefined>
  // The statuses units of this kind can be in. Left out by a tracker that takes any key,
  // as sqlite does (D91).
  listStatuses?(kind: Kind): Promise<TrackerStatus[]>
  // What only the tracker can check (doctor, check 8): each move the rules make is one its
  // workflow allows, in logical statuses; one keyed to a status it lacks is left to
  // listStatuses. Left out by a tracker that allows any move.
  doctor?(transitions: readonly Transition[]): Promise<DoctorFinding[]>
  // Whose items the engine takes: an assignee id. Unset: everyone's (D133). Whose cards the
  // board shows is the viewer's own filter (D144).
  readonly assignee?: string
  // Set by a tracker with text fields of its own beside the body, whichever a person picked to
  // read (D153). Left out, core can keep the acceptance criteria instead (withLocalCriteria).
  readonly keepsSections?: true
  // The day an item is due, or none. Left out by a tracker without due dates, whose items get
  // them in the store (D228). Leaves the version alone.
  setDueDate?(ref: Ref, day: string | undefined): Promise<WorkUnit>
  // How big an item is, in points, or undefined for not estimated. Left out by a tracker without
  // estimates, whose items get them in the store (D236). Leaves the version alone.
  setEstimate?(ref: Ref, points: number | undefined): Promise<WorkUnit>
  // Whether the board takes estimates now, for a tracker where that is a setting of the board, as
  // in Jira. Left out when it always does.
  estimates?(): Promise<boolean>
  // Left out, with people, by a tracker with no assignees, which core then gives souzu's
  // accounts (withLocalAssignees, D218). undefined unassigns. Does not
  // touch the version. Throws NotFound when ref is not an item.
  assign?(ref: Ref, assignee: string | undefined): Promise<WorkUnit>
  // Who items can be assigned to.
  people?(): Promise<Person[]>
  // The open epics an item can go under; left out, with setEpic, by a tracker without them
  // (D184).
  epics?(): Promise<Epic[]>
  // Every item under any of these epics in any of the statuses, whichever sprint it is or was
  // in, closed ones too (D221). Left out by a tracker without epics, or one that cannot tell.
  itemsUnder?(epics: readonly Ref[], statuses: readonly string[]): Promise<WorkUnit[]>
  // undefined takes the item out of its epic. Does not touch the version. Throws NotFound when
  // ref is not an item.
  setEpic?(ref: Ref, epic: Ref | undefined): Promise<WorkUnit>
  // Making epics, in the tracker where it has them, as Jira (D233), else in souzu (D207). Left
  // out, with the two after it, by one whose epics can only be read. Throws InvalidInput on a
  // blank title.
  createEpic?(title: string): Promise<Epic>
  // Throws NotFound for an unknown epic, InvalidInput on a blank title.
  renameEpic?(ref: Ref, title: string): Promise<Epic>
  // Its items are left under no epic. Throws NotFound for an unknown epic.
  deleteEpic?(ref: Ref): Promise<void>
  // A tracker whose epics carry a plan (R4) writes it back with this; left out by the rest.
  // Throws NotFound for an unknown epic.
  planEpic?(ref: Ref, change: EpicPlanChange): Promise<void>
  // The project's components, for a roadmap whose categories are components (R4). Left out,
  // with the three after it, by a tracker without them.
  components?(): Promise<string[]>
  createComponent?(name: string): Promise<void>
  // Throws NotFound for an unknown component.
  renameComponent?(name: string, to: string): Promise<void>
  deleteComponent?(name: string): Promise<void>
  // What writing epic plans needs that only the tracker can check (R4): the fields on the
  // epic's screen, and with components, the right to make them.
  roadmapDoctor?(components: boolean): Promise<DoctorFinding[]>
  // Every engine's heartbeat on the project, one per whose items it takes (D133). Left out,
  // with writeHeartbeat, by a tracker only one process can have open, as sqlite.
  readHeartbeats?(): Promise<Heartbeat[]>
  // Written where heartbeats of the same assignee go; undefined clears that one, so the next
  // engine need not wait for it to go stale.
  writeHeartbeat?(beat: Heartbeat | undefined): Promise<void>

  // Sprints (D201), all left out by a tracker without them. Jira runs its own; a local
  // tracker gets them from core (withLocalSprints). With them, list shows only the items of
  // the active sprint, and none while no sprint is active.
  // The sprints not closed, in board order; undefined when the board runs none, as a Jira
  // board with sprints turned off.
  sprints?(): Promise<Sprint[] | undefined>
  // Turns the tracker's own backlog on for a board that runs neither sprints nor a backlog,
  // as Jira's board features do (D214): the items stay on the board. Throws Forbidden when
  // the tracker refuses whoever souzu reaches it as.
  enableBacklog?(): Promise<void>
  // Every item, grouped by the sprint not closed it is in, the backlog last. The backlog leaves
  // out items in done, the station finished items are in: they were never planned.
  plan?(done: string | undefined): Promise<SprintGroup[]>
  // What a new sprint is called when given no name: the next number (D202).
  nextSprintName?(): Promise<string>
  // Lands in future. Throws InvalidInput on a date that does not parse.
  createSprint?(sprint: SprintPatch): Promise<Sprint>
  // Throws NotFound for an unknown or closed sprint.
  updateSprint?(id: string, patch: SprintPatch): Promise<Sprint>
  // future -> active. Throws InvalidInput when the sprint is not future or lacks a date.
  startSprint?(id: string): Promise<Sprint>
  // active -> closed. Whatever is still in it stays there, done or not: the caller moves the
  // unfinished items out first.
  completeSprint?(id: string): Promise<void>
  // Into a sprint not closed, or with undefined into the backlog. Tasks go with their item.
  moveToSprint?(refs: readonly Ref[], sprint: string | undefined): Promise<void>
  // Archiving (D203). archive and restore are the tracker's own, e.g. Jira's, which then keeps
  // archived issues out of every search; left out, core keeps them out instead (withArchive).
  // archived is core's: what was archived here, the first archived first.
  archive?(refs: readonly Ref[]): Promise<void>
  restore?(refs: readonly Ref[]): Promise<void>
  archived?(): Promise<{ item: WorkUnit; at: string }[]>
  // The sprints closed, the last completed first, for looking back (D203).
  closedSprints?(): Promise<Sprint[]>
  // Every item a sprint held, closed or not, in rank order. Jira counts an item carried over
  // from it as held too. Throws NotFound for an unknown sprint.
  sprintItems?(id: string): Promise<WorkUnit[]>
  // When each item that was in any of these sprints went in and out of sprints, oldest first
  // (D235), the ones since taken out or carried on included. since: when the first of them
  // started, for a tracker that has to look for those.
  sprintMoves?(ids: readonly string[], since: string): Promise<Record<Ref, SprintMove[]>>
}
