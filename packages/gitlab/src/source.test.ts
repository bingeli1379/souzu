import { describeSourceContract } from '@souzu/testkit'
import { describe, expect, it } from 'vite-plus/test'
import type { RestClient } from '@souzu/rest-client'
import { createHttp } from './client'
import { parseOptions } from './index'
import { createGitLabSource } from './source'

const BASE = 'https://gitlab.example.com'
// By their numeric id.
const PEOPLE = ['', 'eli', 'ann', 'bo']

interface FakeIssue {
  iid: number
  title: string
  description: string | null
  state: string
  assignees: string[]
  due_date?: string | null
  notes: { author: { username: string }; created_at: string; body: string; system: boolean }[]
}

// GitLab's issue endpoints as the source calls them, pages of two so paging is exercised.
// was: a path the project had before: GitLab sends reads of it on, and refuses the rest.
function fakeGitLab(project = 'group/sub/proj', was?: string) {
  const issues = new Map<number, FakeIssue>()
  let clock = 0
  const url = (n: number) => `${BASE}/${project}/-/issues/${n}`
  const raw = (i: FakeIssue) => ({
    iid: i.iid,
    web_url: url(i.iid),
    title: i.title,
    description: i.description,
    state: i.state,
    assignees: i.assignees.map((username) => ({ username })),
    due_date: i.due_date ?? null,
  })
  const page = <T>(all: T[], path: string) => {
    const at = Number(/[?&]page=(\d+)/.exec(path)?.[1] ?? '1')
    const more = all.length > at * 2
    return {
      status: 200,
      body: all.slice((at - 1) * 2, at * 2),
      ...(more ? { next: `${BASE}/api/v4${path.replace(/&page=\d+/, '')}&page=${at + 1}` } : {}),
    }
  }
  const http: RestClient = async (method, rawPath, body) => {
    const given = rawPath.replace(`${BASE}/api/v4`, '')
    const before = `/projects/${encodeURIComponent(was ?? '')}`
    const old = was !== undefined && given.startsWith(before)
    if (old && method !== 'GET')
      return {
        status: 405,
        body: { message: 'Non GET methods are not allowed for moved projects' },
      }
    const now = `/projects/${encodeURIComponent(project)}`
    const path = old ? given.replace(before, now) : given
    if (path === now) return { status: 200, body: { path_with_namespace: project } }
    const base = `/projects/${encodeURIComponent(project)}/issues`
    if (method === 'GET' && path.startsWith(`${base}?`)) {
      const who = /assignee_username=([^&]+)/.exec(path)?.[1]
      const open = [...issues.values()].filter(
        (i) => i.state === 'opened' && (who === undefined || i.assignees.includes(who)),
      )
      return page(open.map(raw), path)
    }
    if (
      method === 'GET' &&
      path.startsWith(`/projects/${encodeURIComponent(project)}/members/all?`)
    )
      return page(
        [
          { username: 'eli', name: 'Eli Ye', avatar_url: 'https://gitlab.example/eli.png' },
          { username: 'ann', name: 'Ann', avatar_url: null },
          { username: 'bo' },
        ],
        path,
      )
    const username = /^\/users\?username=(.+)$/.exec(path)?.[1]
    if (username !== undefined) return { status: 200, body: [{ id: PEOPLE.indexOf(username) }] }
    const m = /^(.+)\/(\d+)(\/notes)?/.exec(path)
    const issue = m?.[1] === base ? issues.get(Number(m[2])) : undefined
    if (issue === undefined) return { status: 404, body: { message: '404 Not found' } }
    if (m?.[3] !== undefined) {
      if (method === 'POST') {
        issue.notes.push({
          author: { username: 'souzu-bot' },
          created_at: new Date(++clock * 1000).toISOString(),
          body: (body as { body: string }).body,
          system: false,
        })
        return { status: 201, body: {} }
      }
      return page(issue.notes, path)
    }
    if (method === 'PUT') {
      const change = body as {
        state_event?: string
        title?: string
        assignee_ids?: number[]
        due_date?: string
      }
      if (change.state_event !== undefined)
        issue.state = change.state_event === 'close' ? 'closed' : 'opened'
      if (change.title !== undefined) issue.title = change.title
      // 0 is nobody, and a free plan keeps only the first.
      if (change.assignee_ids !== undefined)
        issue.assignees = change.assignee_ids.slice(0, 1).flatMap((id) => PEOPLE[id] || [])
      if (change.due_date !== undefined) issue.due_date = change.due_date || null
      return { status: 200, body: raw(issue) }
    }
    return { status: 200, body: raw(issue) }
  }
  const add = (title: string, description: string | null, more: Partial<FakeIssue> = {}) => {
    const iid = issues.size + 1
    issues.set(iid, { iid, title, description, state: 'opened', assignees: [], notes: [], ...more })
    return iid
  }
  return { http, issues, add, url }
}

const options = { baseUrl: BASE, project: 'group/sub/proj', token: 't' }

describeSourceContract('gitlab (fake)', async () => {
  const gl = fakeGitLab()
  return {
    source: createGitLabSource(gl.http, options),
    open: async (title, body, comments = []) => {
      const n = gl.add(title, body === '' ? null : body)
      const notes = gl.issues.get(n)?.notes ?? []
      for (const c of comments)
        notes.push({
          author: { username: 'eli' },
          created_at: `2026-12-05T00:00:0${notes.length}Z`,
          body: c,
          system: false,
        })
      return gl.url(n)
    },
    closeElsewhere: async (key) => {
      const issue = gl.issues.get(Number(/\d+$/.exec(key)?.[0]))
      if (issue !== undefined) issue.state = 'closed'
    },
  }
})

describe('gitlab source', () => {
  it('takes every open issue with its assignees, reads every page, and leaves out what GitLab says itself (D158)', async () => {
    const gl = fakeGitLab()
    gl.add('mine 1', 'a', { assignees: ['eli'] })
    gl.add('theirs', 'b', { assignees: ['ann'] })
    gl.add('mine 2', null, {
      assignees: ['eli'],
      notes: [
        {
          author: { username: 'eli' },
          created_at: '1',
          body: 'changed the description',
          system: true,
        },
        { author: { username: 'ann' }, created_at: '2', body: 'Looks fine.', system: false },
      ],
    })
    gl.add('mine 3', 'c', { assignees: ['eli'] })
    const mine = createGitLabSource(gl.http, { ...options, assignee: 'eli' })
    expect((await mine.list()).map((i) => [i.name, i.title, i.body, i.assignees])).toEqual([
      ['#1', 'mine 1', 'a', ['eli']],
      ['#2', 'theirs', 'b', ['ann']],
      ['#3', 'mine 2', '', ['eli']],
      ['#4', 'mine 3', 'c', ['eli']],
    ])
    expect(mine.assignee).toBe('eli')
    expect(await mine.people?.()).toEqual([
      { id: 'eli', name: 'Eli Ye', avatar: 'https://gitlab.example/eli.png' },
      { id: 'ann', name: 'Ann' },
      { id: 'bo', name: 'bo' },
    ])
    expect((await mine.get(gl.url(3)))?.comments).toEqual([
      { author: 'ann', createdAt: '2', body: 'Looks fine.' },
    ])
  })

  it('reaches an issue of another project by its URL, and refuses one from another GitLab', async () => {
    const gl = fakeGitLab('other/repo')
    gl.add('elsewhere', 'x')
    const source = createGitLabSource(gl.http, options)
    expect((await source.get(gl.url(1)))?.issue.title).toBe('elsewhere')
    expect((await source.get(`${BASE}/other/repo/-/work_items/1`))?.issue.title).toBe('elsewhere')
    await expect(source.get('https://github.com/o/r/issues/1')).rejects.toThrow('not an issue URL')
  })

  it('names the address an issue had before GitLab called it a work item, and the other way', async () => {
    const gl = fakeGitLab()
    const n = gl.add('one', 'x')
    const [listed] = await createGitLabSource(gl.http, options).list()
    const [from, to] = listed?.key.includes('/issues/')
      ? ['issues', 'work_items']
      : ['work_items', 'issues']
    expect(listed?.key.endsWith(`/-/${from}/${n}`)).toBe(true)
    expect(listed?.formerKeys).toEqual([listed?.key.replace(`/-/${from}/`, `/-/${to}/`)])
  })

  it('keeps the keys of a project moved since, and writes to the path it has now', async () => {
    const gl = fakeGitLab('new/proj', 'group/sub/proj')
    const n = gl.add('one', 'x')
    const key = `${BASE}/group/sub/proj/-/issues/${n}`
    const open = () => createGitLabSource(gl.http, options)
    expect((await open().list()).map((i) => [i.key, i.url])).toEqual([[key, gl.url(n)]])
    // Before any list too, right after a start.
    expect((await open().get(key))?.issue).toMatchObject({ key, url: gl.url(n) })
    await open().comment(key, 'Done.')
    expect(gl.issues.get(n)?.notes.map((c) => c.body)).toEqual(['Done.'])
    await open().close(key)
    expect(gl.issues.get(n)?.state).toBe('closed')
  })

  it('leaves the key as GitLab gives it when the project was typed in another case', async () => {
    const gl = fakeGitLab('Group/Sub/Proj', 'group/sub/proj')
    gl.add('one', null)
    const source = createGitLabSource(gl.http, options)
    expect((await source.list())[0]?.key).toBe(gl.url(1))
    expect((await source.get(gl.url(1)))?.issue.key).toBe(gl.url(1))
  })

  it('says where its issues live, however the address was typed', () => {
    const gl = fakeGitLab()
    const place = (given: object) =>
      createGitLabSource(gl.http, parseOptions({ token: 't', ...given })).place
    expect(place({ project: 'Group/Proj' })).toBe('gitlab.com/group/proj')
    expect(place({ baseUrl: 'https://GitLab.com/', project: 'group/proj' })).toBe(
      'gitlab.com/group/proj',
    )
    expect(place({ baseUrl: BASE, project: 'g/p' })).toBe('gitlab.example.com/g/p')
  })

  it('says what is wrong with the options, gitlab.com when no address is given', () => {
    expect(parseOptions({ project: '/g/p/', token: 't' })).toEqual({
      baseUrl: 'https://gitlab.com',
      project: 'g/p',
      token: 't',
    })
    expect(parseOptions({ baseUrl: 'https://git.me/', project: 'g/p', token: 't' }).baseUrl).toBe(
      'https://git.me',
    )
    expect(() => parseOptions({ project: 'p', token: 't' })).toThrow('group/name')
    expect(() => parseOptions({ baseUrl: 'git.me', project: 'g/p', token: 't' })).toThrow('address')
    expect(() => parseOptions({ project: 'g/p' })).toThrow('token')
  })
})

// The real thing (D154): GITLAB_TOKEN with the api scope on GITLAB_TEST_PROJECT, at GITLAB_URL
// (gitlab.com when unset). Each run opens a handful of issues there and closes them at the end.
if (process.env['SOUZU_TEST_GITLAB'] === '1') {
  const baseUrl = process.env['GITLAB_URL'] ?? 'https://gitlab.com'
  const token = process.env['GITLAB_TOKEN'] ?? ''
  const project = process.env['GITLAB_TEST_PROJECT'] ?? ''
  describeSourceContract('gitlab', async () => {
    const http = createHttp(baseUrl, token)
    const at = `/projects/${encodeURIComponent(project)}/issues`
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await http(method, path, body)
      if (res.status >= 400) throw new Error(`${method} ${path}: ${res.status}`)
      return res.body as { web_url: string; iid: number }
    }
    return {
      source: createGitLabSource(http, { baseUrl, project, token }),
      open: async (title, body, comments = []) => {
        const issue = await call('POST', at, { title, description: body })
        for (const c of comments) await call('POST', `${at}/${issue.iid}/notes`, { body: c })
        return issue.web_url
      },
      closeElsewhere: async (key) => {
        await call('PUT', `${at}/${/\d+$/.exec(key)?.[0]}`, { state_event: 'close' })
      },
    }
  })
}
