import type { Person } from './tracker'

// Where items come from when the board itself lives in souzu, as GitHub or GitLab issues
// (D154). An issue goes in when it is open and leaves when souzu is done with it; everything
// in between stays on the local tracker.
export interface SourceIssue {
  // Unique across every repo or project the source could ever point at, e.g. its web URL, so
  // a link kept from another repo never matches one of this repo's issues.
  key: string
  // Keys it had before, where the source's addresses changed: a link kept under one is still
  // this issue's.
  formerKeys?: readonly string[]
  // What people call it, e.g. #12.
  name: string
  url: string
  title: string
  body: string
  closed: boolean
  // Who it is assigned to over there, by the id people() lists them under (D158).
  assignees: readonly string[]
  // The day it is due, where issues have one, as GitLab's (D233).
  dueDate?: string
  // Where issues nest, as GitHub's sub-issues (D207): the key of the issue it sits under, and
  // whether others sit under it. Unset: neither.
  parent?: string
  nests?: true
}

export interface SourceComment {
  author: string
  createdAt: string
  body: string
}

export interface SourcePort {
  // Every open issue, all of them on the board (D158). May lag writes by a few seconds, as
  // GitHub's does: callers check a change it suggests with get.
  list(): Promise<SourceIssue[]>
  // Whose issues the agents work on, as a tracker's assignee; unset: everyone's (D158).
  readonly assignee?: string
  // Where its issues live, the same text for the same repo or project however its address was
  // typed, e.g. github.com/owner/name: one place feeds one board (D245). Unset, two boards on it
  // are not told apart.
  readonly place?: string
  // Who issues can be assigned to, for the board's filter.
  people?(): Promise<Person[]>
  // Reads the issue itself, never behind. undefined when it is gone: deleted, moved away, or
  // out of the token's reach.
  get(key: string): Promise<{ issue: SourceIssue; comments: SourceComment[] } | undefined>
  comment(key: string, body: string): Promise<void>
  close(key: string): Promise<void>
  reopen(key: string): Promise<void>
  // What a card changes on its issue (D233), each left out by a source that cannot.
  retitle?(key: string, title: string): Promise<void>
  // Everyone it is then assigned to, ids of people(); answers who the source took, as one that
  // allows a single assignee keeps only the first.
  assign?(key: string, assignees: readonly string[]): Promise<readonly string[]>
  // undefined takes the day off. Left out by a source whose issues have none, as GitHub's.
  setDueDate?(key: string, day: string | undefined): Promise<void>
  // An epic as an issue others sit under (D207), both left out by a source whose issues do not
  // nest. createIssue opens one with nothing in it; setParent with undefined takes the child
  // out from under the one it sits under.
  createIssue?(title: string): Promise<SourceIssue>
  setParent?(child: string, parent: string | undefined): Promise<void>
}
