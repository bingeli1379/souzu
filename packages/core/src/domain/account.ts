// Who someone is comes from the auth plugin; what they may do is souzu's own (D89). A viewer
// changes nothing (D227): the server turns their writes away before any use case.
export type Access = 'admin' | 'maintainer' | 'member' | 'viewer'

export const ACCESS_LEVELS: readonly Access[] = ['admin', 'maintainer', 'member', 'viewer']

export interface Identity {
  userId: string
  displayName: string
}

export interface Account extends Identity {
  // What they type at the login page.
  username: string
  access: Access
  disabled: boolean
  createdAt: string
  // Who the outside system says this is, bound at the first sign in (auth-http, D90). Unset
  // for an account souzu keeps, and for one an admin added that has not signed in yet.
  externalId?: string
}

export const MIN_PASSWORD_LENGTH = 8

// Who decides what the team and its agents work on: the flow, sprints, epics, the roadmap. Asked
// this way round, so an access level added later gets nothing by default.
export const plansWork = (a: Pick<Account, 'access'>): boolean =>
  a.access === 'admin' || a.access === 'maintainer'

export const isActiveAdmin = (a: Account): boolean => a.access === 'admin' && !a.disabled
