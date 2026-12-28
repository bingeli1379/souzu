import type { Access, Account } from '../../domain/account'
import type { CancelMode, CancelReason, Denial, Outcome, Run, Verdict } from '../../domain/run'
import type { Epic, Ref } from '../../domain/work-unit'
import type { SourceLink } from '../../domain/source-link'
import type { EpicPlacement, Phase } from '../../domain/roadmap'
import type { Sprint } from '../../domain/sprint'
import type { SprintMove } from '../../domain/sprint-report'
import type { StatusChange } from '../../domain/status-history'

export interface NewRun {
  target: Ref
  item: Ref
  rule: string
  agent: string
  attempt: number
  // The status the item was claimed from.
  from: string
  workspace: string
  leaseSeconds: number
}

export interface NewAccount {
  // The store makes one when left out.
  userId?: string
  username: string
  displayName: string
  access: Access
  // Only for accounts the store keeps the password of (auth-builtin).
  passwordHash?: string
  externalId?: string
}

export interface AccountChange {
  displayName?: string
  access?: Access
  disabled?: boolean
  externalId?: string
}

export interface Session {
  userId: string
  // The ttl it was issued under: once the config says otherwise it is over (D89).
  ttl: string
  // Unset when the ttl is never.
  expiresAt?: string
  createdAt: string
}

// The settings kept in the store, each with versions of its own: the flow (D91), edited by
// an admin or a maintainer; the instance's, the tracker's (D105), the agents (D107), the
// repositories (D120), the list of boards (D155) and the assistant (D205), by an admin only. The flow, the tracker
// and the board document are each board's own, kept as doc@board (scopedStore).
export type BoardDoc = 'flow' | 'tracker' | 'board' | 'roadmap'
export type SettingsDoc =
  | BoardDoc
  | 'instance'
  | 'agents'
  | 'repos'
  | 'boards'
  | 'assistant'
  | `${BoardDoc}@${string}`

// One save of a settings document. The store keeps it as given; the engine checks it.
export interface SettingsVersion {
  version: number
  value: unknown
  // The name of whoever saved it, copied at the time; empty when nobody signs in.
  savedBy: string
  savedAt: string
}

export interface ApiToken {
  id: string
  userId: string
  name: string
  expiresAt?: string
  createdAt: string
}

// The engine's own state: Runs, the global pause, the settings, and who may sign in with what. A plugin role, like the tracker (D78).
// The store stamps every time from the Clock.
// A unit's status among those sharing its tracker status. from is set only while the engine
// moves it to another group: the status it leaves, which is where it still is until the
// tracker has moved it (D104). at is the unit's updatedAt when the entry was written: a status
// change in the tracker after it means a person moved the unit there and back (D140).
export interface UnitStation {
  status: string
  from?: string
  at?: string
}

// The compare in setUnitStatus's compare-and-set, for a store that compares in code.
export const sameUnitStation = (a?: UnitStation, b?: UnitStation): boolean =>
  a?.status === b?.status && a?.from === b?.from && a?.at === b?.at

// An epic souzu keeps, with the issue it is over there where a source's issues nest (D207).
export interface KeptEpic extends Epic {
  issue?: string
}

export interface StorePort {
  // Throws RunConflict when the target already has a live Run (invariant 1).
  createRun(run: NewRun): Promise<Run>
  // Throws NotFound for an unknown id.
  getRun(id: string): Promise<Run>
  renewLease(id: string, leaseSeconds: number): Promise<void>
  // The agent did something: lastActivityAt becomes now.
  touch(id: string): Promise<void>
  recordSession(id: string, sessionId: string): Promise<void>
  // The agent's latest process group: a runner may start its CLI again within one Run (D137).
  recordProcess(id: string, host: string, pid: number): Promise<void>
  // What the agent's CLI refused it, as the runner read it when the agent exited (D107).
  recordDenials(id: string, denials: Denial[]): Promise<void>
  // Keeps the first report; throws InvalidInput on a second one or once the Run is over.
  report(id: string, verdict: Verdict, summary: string): Promise<void>
  // Counts what the agent made, for checking its verdict later.
  bumpProduced(id: string, key: 'questions' | 'tasks'): Promise<void>
  // to: where the engine moved the item, when it moved it.
  finishRun(id: string, outcome: Outcome, to?: string): Promise<void>
  // Only on a live Run. The first request's time stays. A later hard one turns a soft cancel
  // hard, and its reason replaces the soft one's: it is what ended the Run, e.g. Stop pressed
  // while the hold label it sets was already seen. Nothing turns a hard cancel back.
  requestCancel(id: string, mode: CancelMode, by: CancelReason): Promise<void>
  liveRuns(): Promise<Run[]>
  // Newest first.
  runsFor(target: Ref): Promise<Run[]>
  // Every Run started at or after this time, newest first (D231).
  runsSince(at: string): Promise<Run[]>
  // The global pause (stop-and-recovery.md). Survives a restart; a new store starts paused,
  // so nothing runs until someone turns the engine on (D114).
  isPaused(): Promise<boolean>
  setPaused(paused: boolean): Promise<void>
  // The newest Run of each target, where that Run ended in outcome.
  latestRunsEndedIn(outcome: Outcome): Promise<Run[]>

  // Undefined until the first save of that document.
  latestSettings(doc: SettingsDoc): Promise<SettingsVersion | undefined>
  // Compare-and-set on the version latestSettings gave, undefined before the first save.
  // Throws SettingsConflict when another save came in between. Each document counts its
  // versions up from 1.
  saveSettings(
    doc: SettingsDoc,
    expected: number | undefined,
    value: unknown,
    savedBy: string,
  ): Promise<SettingsVersion>
  // Every save of that document, newest first.
  settingsHistory(doc: SettingsDoc): Promise<SettingsVersion[]>

  // Which status each item or task is in where several share its tracker status (D104); a
  // unit with no entry is in the first of them. Only refs that have one come back.
  unitStatuses(refs: readonly Ref[]): Promise<Record<Ref, UnitStation>>
  // Compare-and-set on the whole entry, undefined meaning none: false, writing nothing, when
  // the entry is not expected. next undefined clears it.
  setUnitStatus(
    ref: Ref,
    expected: UnitStation | undefined,
    next: UnitStation | undefined,
  ): Promise<boolean>

  // Every issue a source brought in (D154), whichever source it came from.
  sourceLinks(): Promise<SourceLink[]>
  // Writes the link of link.issue, replacing the one it had.
  saveSourceLink(link: SourceLink): Promise<void>

  // A local tracker's sprints (D201), in the order first saved; core keeps them for trackers
  // without sprints of their own.
  sprints(): Promise<Sprint[]>
  // Writes the sprint of sprint.id, replacing the one it had.
  saveSprint(sprint: Sprint): Promise<void>
  // Which sprint each item is in; an item with none is in the backlog. Only refs that have
  // one come back.
  itemSprints(refs: readonly Ref[]): Promise<Record<Ref, string>>
  // undefined takes them out of any sprint. Keeps the move of each item it changes (D235).
  setItemSprint(refs: readonly Ref[], sprint: string | undefined, at: string): Promise<void>
  // Every item's moves between sprints, in the order written.
  everySprintMove(): Promise<Record<Ref, SprintMove[]>>
  // Drops the item's sprint and its moves, as when the item is deleted.
  forgetItemSprint(ref: Ref): Promise<void>

  // A local tracker's epics (D207), in the order first saved; core keeps them for trackers
  // without epics of their own.
  epics(): Promise<KeptEpic[]>
  // Writes the epic of epic.ref, replacing the one it had.
  saveEpic(epic: KeptEpic): Promise<void>
  // Removes the epic and takes every item out of it. Removing one it lacks changes nothing.
  deleteEpic(ref: Ref): Promise<void>
  // Which epic each item is under. Only refs that have one come back.
  itemEpics(refs: readonly Ref[]): Promise<Record<Ref, Ref>>
  // undefined takes them out of any epic.
  setItemEpic(refs: readonly Ref[], epic: Ref | undefined): Promise<void>

  // The account each item is assigned to (D218); core keeps it for trackers without assignees
  // of their own. Only refs that have one come back.
  itemAssignees(refs: readonly Ref[]): Promise<Record<Ref, string>>
  // undefined unassigns.
  setItemAssignee(ref: Ref, userId: string | undefined): Promise<void>

  // The day each item is due (D228); undefined takes it off. Only refs that have one come back.
  itemDueDates(refs: readonly Ref[]): Promise<Record<Ref, string>>
  setItemDueDate(ref: Ref, day: string | undefined): Promise<void>
  // How big each item is, in points (D236); undefined takes it off. Only refs that have one come
  // back.
  itemEstimates(refs: readonly Ref[]): Promise<Record<Ref, number>>
  setItemEstimate(ref: Ref, points: number | undefined): Promise<void>
  // Acceptance criteria on a tracker without text fields of its own (D232), only of the items
  // that have any. undefined clears them.
  itemCriteria(refs: readonly Ref[]): Promise<Record<Ref, string>>
  setItemCriteria(ref: Ref, text: string | undefined): Promise<void>

  // The statuses each item has entered (D219), in the order written. Only refs that have any
  // come back.
  statusHistory(refs: readonly Ref[]): Promise<Record<Ref, StatusChange[]>>
  // Every item's, for counting over the whole board (D231).
  everyStatusHistory(): Promise<Record<Ref, StatusChange[]>>
  addStatusChange(ref: Ref, change: StatusChange): Promise<void>
  // Replaces all the item has, in this order; empty forgets it. All or nothing.
  setStatusHistory(ref: Ref, changes: readonly StatusChange[]): Promise<void>

  // A board's roadmap (D206, D208): the phases of its epics, oldest first, and where each epic
  // sits. Keyed by epic ref, whether the epic is the tracker's or souzu's.
  roadmapPhases(): Promise<Phase[]>
  // Writes the phase of phase.id, replacing the one it had.
  savePhase(phase: Phase): Promise<void>
  // Removing one it lacks changes nothing.
  deletePhase(id: string): Promise<void>
  epicPlacements(): Promise<EpicPlacement[]>
  // Writes the placement of placement.epic, replacing the one it had.
  savePlacement(placement: EpicPlacement): Promise<void>
  // Takes the epic off the roadmap: its placement and every phase of it.
  forgetEpic(epic: Ref): Promise<void>

  // The items a person archived (D203), each with when, oldest first. The tracker keeps them;
  // what is archived is off the board, the backlog and the history.
  archivedItems(): Promise<{ ref: Ref; at: string }[]>
  // at undefined restores them. Archiving one archived already keeps its first time.
  setArchived(refs: readonly Ref[], at: string | undefined): Promise<void>

  // Throws InvalidInput when the userId, the username or the externalId is taken.
  createAccount(account: NewAccount): Promise<Account>
  getAccount(userId: string): Promise<Account | undefined>
  findAccount(username: string): Promise<Account | undefined>
  findAccountByExternalId(externalId: string): Promise<Account | undefined>
  // Oldest first.
  listAccounts(): Promise<Account[]>
  // Throws NotFound for an unknown userId.
  updateAccount(userId: string, change: AccountChange): Promise<Account>
  passwordHash(userId: string): Promise<string | undefined>
  setPasswordHash(userId: string, hash: string): Promise<void>
  // With its sessions and API tokens. What it wrote keeps the name it was written under.
  deleteAccount(userId: string): Promise<void>

  // Tokens are kept by their hash only; the token itself is never stored.
  createSession(tokenHash: string, session: Omit<Session, 'createdAt'>): Promise<void>
  getSession(tokenHash: string): Promise<Session | undefined>
  deleteSession(tokenHash: string): Promise<void>
  createApiToken(tokenHash: string, token: Omit<ApiToken, 'id' | 'createdAt'>): Promise<ApiToken>
  apiTokenByHash(tokenHash: string): Promise<ApiToken | undefined>
  // Oldest first.
  apiTokensOf(userId: string): Promise<ApiToken[]>
  deleteApiToken(id: string): Promise<void>
}
