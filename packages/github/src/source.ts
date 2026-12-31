import type { Person, SourceComment, SourceIssue, SourcePort } from '@souzu/core'
import { pages, type RestClient, type RestResponse } from '@souzu/rest-client'
import { GitHubHttpError } from './client'

export interface GitHubOptions {
  // owner/name
  repo: string
  token: string
  // A login: the agents work only on issues assigned to it, while every open issue comes onto
  // the board. Unset: everyone's (D158).
  assignee?: string
}

interface RawIssue {
  id: number
  number: number
  html_url: string
  // The API's URL of the issue it is a sub-issue of (D207).
  parent_issue_url?: string | null
  sub_issues_summary?: { total: number }
  title: string
  body: string | null
  state: string
  assignees?: { login: string }[]
  pull_request?: unknown
}

interface RawComment {
  user: { login: string } | null
  created_at: string
  body: string | null
}

// Each key is the issue's web URL, which names its repo too, so a link kept from a repo the
// Tracker page no longer points at still reaches its own issue (D154).
function partsOf(key: string): { repo: string; number: string } | undefined {
  const m = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/issues\/(\d+)$/.exec(key)
  return m === null ? undefined : { repo: m[1] ?? '', number: m[2] ?? '' }
}
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

// The web URL, the key, of an issue the API names by its own URL.
function keyOf(api: string): string {
  const m = /^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)$/.exec(api)
  if (m === null) throw new Error(`not a GitHub API issue URL: ${api}`)
  return `https://github.com/${m[1]}/${m[2]}/issues/${m[3]}`
}

const toIssue = (r: RawIssue, keyed: (url: string) => string): SourceIssue => ({
  key: keyed(r.html_url),
  name: `#${r.number}`,
  url: r.html_url,
  title: r.title,
  body: r.body ?? '',
  closed: r.state === 'closed',
  assignees: (r.assignees ?? []).map((a) => a.login),
  ...(r.parent_issue_url == null ? {} : { parent: keyed(keyOf(r.parent_issue_url)) }),
  ...((r.sub_issues_summary?.total ?? 0) > 0 ? { nests: true as const } : {}),
})

export function createGitHubSource(http: RestClient, options: GitHubOptions): SourcePort {
  const call = async (method: string, path: string, body?: unknown): Promise<RestResponse> => {
    const res = await http(method, path, body)
    if (res.status >= 400) {
      const message = (res.body as { message?: string } | undefined)?.message ?? ''
      throw new GitHubHttpError(`GitHub ${method} ${path}: ${res.status} ${message}`, res.status)
    }
    return res
  }
  const all = async <T>(path: string): Promise<T[]> => {
    const out: T[] = []
    for await (const res of pages(call, path)) out.push(...(res.body as T[]))
    return out
  }
  // What the configured repo is called now. Renamed on GitHub, reads of the old name are sent on
  // while every issue answers with the new one. Its keys stay under the configured name, or each
  // open issue would come in again as a second card. Writes go to the name it has now: a POST
  // that is sent on can arrive as a GET, which answers 200 and writes nothing.
  let current: string | undefined
  async function repoNow(): Promise<string> {
    if (current !== undefined) return current
    const res = await http('GET', `/repos/${options.repo}`)
    const found = (res.body as { full_name?: string } | undefined)?.full_name
    if (res.status >= 400 || found === undefined) return options.repo
    return (current = found)
  }
  // By case alone it is the same name, and the key is the one GitHub gives.
  const keyed = (url: string): string => {
    const parts = partsOf(url)
    return parts !== undefined &&
      current !== undefined &&
      same(parts.repo, current) &&
      !same(parts.repo, options.repo)
      ? `https://github.com/${options.repo}/issues/${parts.number}`
      : url
  }
  async function pathOf(key: string): Promise<string> {
    const parts = partsOf(key)
    if (parts === undefined) throw new Error(`not a GitHub issue URL: ${key}`)
    const repo = same(parts.repo, options.repo) ? await repoNow() : parts.repo
    return `/repos/${repo}/issues/${parts.number}`
  }
  return {
    ...(options.assignee === undefined ? {} : { assignee: options.assignee }),
    place: `github.com/${options.repo}`.toLowerCase(),
    people: () => people(http, options.repo),
    async list() {
      const raw = await all<RawIssue>(`/repos/${options.repo}/issues?state=open&per_page=100`)
      // The issues list carries pull requests too.
      const issues = raw.filter((r) => r.pull_request === undefined)
      // Asked for again when no issue says.
      current = issues[0] === undefined ? undefined : partsOf(issues[0].html_url)?.repo
      return issues.map((r) => toIssue(r, keyed))
    },
    async get(key) {
      const path = await pathOf(key)
      let issue: RawIssue
      try {
        issue = (await call('GET', path)).body as RawIssue
      } catch (e) {
        // 404 gone or out of reach, 410 deleted.
        if (e instanceof GitHubHttpError && (e.status === 404 || e.status === 410)) return undefined
        throw e
      }
      const comments = await all<RawComment>(`${path}/comments?per_page=100`)
      return {
        issue: toIssue(issue, keyed),
        comments: comments.map((c): SourceComment => ({
          author: c.user?.login ?? 'ghost',
          createdAt: c.created_at,
          body: c.body ?? '',
        })),
      }
    },
    async comment(key, body) {
      await call('POST', `${await pathOf(key)}/comments`, { body })
    },
    async close(key) {
      await call('PATCH', await pathOf(key), { state: 'closed', state_reason: 'completed' })
    },
    async reopen(key) {
      await call('PATCH', await pathOf(key), { state: 'open' })
    },
    async assign(key, assignees) {
      const issue = (await call('PATCH', await pathOf(key), { assignees })).body as RawIssue
      return toIssue(issue, keyed).assignees
    },
    // Epics are issues with sub-issues (D207), which every GitHub plan has.
    async createIssue(title) {
      const made = await call('POST', `/repos/${await repoNow()}/issues`, { title })
      return toIssue(made.body as RawIssue, keyed)
    },
    async retitle(key, title) {
      await call('PATCH', await pathOf(key), { title })
    },
    // Sub-issues are named by the issue's id, not its number; a child moves from one parent
    // to another in one call.
    async setParent(child, parent) {
      const raw = (await call('GET', await pathOf(child))).body as RawIssue
      const now = raw.parent_issue_url == null ? undefined : keyed(keyOf(raw.parent_issue_url))
      if (now === parent) return
      if (parent === undefined) {
        if (now !== undefined)
          await call('DELETE', `${await pathOf(now)}/sub_issue`, { sub_issue_id: raw.id })
        return
      }
      await call('POST', `${await pathOf(parent)}/sub_issues`, {
        sub_issue_id: raw.id,
        replace_parent: true,
      })
    },
  }
}

// Who issues in the repo can be assigned to, for the Tracker page and the board's filter.
export async function people(http: RestClient, repo: string): Promise<Person[]> {
  const out: Person[] = []
  for await (const res of pages(http, `/repos/${repo}/assignees?per_page=100`)) {
    if (res.status >= 400) {
      const message = (res.body as { message?: string } | undefined)?.message ?? ''
      throw new Error(`GitHub could not read ${repo}: ${res.status} ${message}`)
    }
    out.push(
      ...(res.body as { login: string; avatar_url?: string }[]).map((u) => ({
        id: u.login,
        name: u.login,
        ...(u.avatar_url === undefined ? {} : { avatar: u.avatar_url }),
      })),
    )
  }
  return out
}
