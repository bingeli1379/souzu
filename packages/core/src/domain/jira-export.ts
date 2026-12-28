import type { Ref } from './work-unit'
import { wikiToMarkdown } from './jira-wiki'

export interface ExportedIssue {
  ref: Ref
  title: string
  type: string
  status: string
  // Jira's three groups of statuses, whatever a status is called; unset when it is not told.
  group?: 'to-do' | 'in-progress' | 'done'
  parent?: Ref
  body: string
  dueDate?: string
  // Its story points (D236).
  estimate?: number
  labels: string[]
  assignee?: string
  comments: { by?: string; on?: string; body: string }[]
  // Custom fields with something in them, as text.
  fields: Record<string, string>
}

// The columns by what an English and a Traditional Chinese account get (D229): Jira names them
// in the language of whoever exports. The Chinese ones are from a real export.
const COLUMNS = {
  ref: ['issue key', 'work item key', 'key', '議題索引鍵', '工作項目索引鍵'],
  title: ['summary', '摘要'],
  type: ['issue type', 'work type', 'work item type', '議題類型', '工作類型'],
  status: ['status', '狀態'],
  group: ['status category', '狀態類別'],
  parent: ['parent key', '父系索引鍵'],
  parentId: ['parent', 'parent id', '父系'],
  id: ['issue id', 'work item id', '議題 id'],
  body: ['description', '描述'],
  due: ['due date', '截止日期'],
  labels: ['labels', '標籤'],
  comments: ['comment', 'comments', '留言'],
} as const
// Each name next to the column with the person's id, which is all a comment tells.
const PEOPLE: readonly (readonly [readonly string[], readonly string[]])[] = [
  [
    ['assignee', '受託人'],
    ['assignee id', '受託人 id'],
  ],
  [
    ['reporter', '回報者'],
    ['reporter id', '回報者 id'],
  ],
  [
    ['creator', '建立者'],
    ['creator id', '建立者 id'],
  ],
  [
    ['watchers', '追蹤者'],
    ['watchers id', '追蹤者 id'],
  ],
]
// What Jira calls the field its boards estimate in, by default and on older projects. The name is
// the same in every language.
const STORY_POINTS = /^story points?(?: estimate)?$/i
const CUSTOM = /^(?:custom field|自訂欄位) \((.+)\)$/i
// Jira's own bookkeeping, which says nothing on a card.
const NOISE = new Set(['rank', 'development', 'issue color', '議題顏色'])
const GROUPS: Record<string, ExportedIssue['group']> = {
  'to do': 'to-do',
  待辦事項: 'to-do',
  'in progress': 'in-progress',
  進行中: 'in-progress',
  done: 'done',
  完成: 'done',
}

// A CSV as Jira and spreadsheets write it: quotes doubled inside quotes, new lines in a cell.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const source = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (source[i + 1] === '"') cell += source[++i]
      else quoted = false
    } else if (c === '"' && cell === '') quoted = true
    else if (c === ',') {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      rows.push([...row, cell])
      row = []
      cell = ''
    } else cell += c
  }
  if (cell !== '' || row.length > 0) rows.push([...row, cell])
  return rows.filter((r) => r.some((v) => v !== ''))
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const ZH_MONTHS = '一 二 三 四 五 六 七 八 九 十 十一 十二'.split(' ').map((m) => `${m}月`)

// "31/Dec/26 12:00 AM" and "31/十二月/26 12:00 上午", and a plain 2026-12-31: the day of it.
export function exportedDay(text: string): string | undefined {
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(text.trim())?.[1]
  if (iso !== undefined) return iso
  const found = /^(\d{1,2})[/ -]([^/ -]+)[/ -](\d{4}|\d{2})(?:\D|$)/.exec(text.trim())
  if (found === null) return undefined
  const [, day = '', name = '', year = ''] = found
  const month =
    Math.max(
      ZH_MONTHS.indexOf(name),
      MONTHS.indexOf(name.toLowerCase().slice(0, 3)),
      /^(\d{1,2})月$/.test(name) ? Number.parseInt(name, 10) - 1 : -1,
    ) + 1
  if (month < 1 || month > 12) return undefined
  const full = year.length === 2 ? `20${year}` : year
  return `${full}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`
}

// What an export holds. `missing` names what it lacks to be one; `unread` counts dates in a
// form not known here, which are left out.
export function readJiraExport(csv: string): {
  issues: ExportedIssue[]
  missing: string[]
  unread: number
} {
  const [header = [], ...rows] = parseCsv(csv)
  const names = header.map((h) => h.trim().toLowerCase())
  const at = (known: readonly string[]): number[] =>
    names.flatMap((n, i) => (known.includes(n) ? [i] : []))
  const column = Object.fromEntries(
    Object.entries(COLUMNS).map(([k, known]) => [k, at(known)]),
  ) as Record<keyof typeof COLUMNS, number[]>
  const missing = (
    [
      ['ref', 'Issue key'],
      ['title', 'Summary'],
      ['type', 'Issue Type'],
      ['status', 'Status'],
    ] as const
  ).flatMap(([k, name]) => (column[k].length === 0 ? [name] : []))
  if (missing.length > 0) return { issues: [], missing, unread: 0 }

  const all = (row: string[], k: keyof typeof COLUMNS): string[] =>
    column[k].map((i) => row[i]?.trim() ?? '').filter((v) => v !== '')
  const custom = header.flatMap((h, i) => {
    const name = CUSTOM.exec(h.trim())?.[1]
    return name === undefined || NOISE.has(name.toLowerCase()) ? [] : [[i, name] as const]
  })
  const nameOf = new Map<string, string>()
  const byId = new Map<string, Ref>()
  for (const row of rows) {
    for (const [name, id] of PEOPLE) {
      const ids = at(id)
      at(name).forEach((n, i) => {
        const [who = '', key = ''] = [row[n], row[ids[i] ?? -1]]
        if (who !== '' && key !== '') nameOf.set(key, who)
      })
    }
    const [id, ref] = [all(row, 'id')[0], all(row, 'ref')[0]]
    if (id !== undefined && ref !== undefined) byId.set(id, ref)
  }
  let unread = 0
  const issues = rows.flatMap((row): ExportedIssue[] => {
    const ref = all(row, 'ref')[0]
    if (ref === undefined) return []
    const due = all(row, 'due')[0]
    const dueDate = due === undefined ? undefined : exportedDay(due)
    if (due !== undefined && dueDate === undefined) unread++
    const group = GROUPS[(all(row, 'group')[0] ?? '').toLowerCase()]
    const parent = all(row, 'parent')[0] ?? byId.get(all(row, 'parentId')[0] ?? '')
    const assignee = at(PEOPLE[0]![0])
      .map((i) => row[i]?.trim() ?? '')
      .find((v) => v !== '')
    return [
      {
        ref,
        title: all(row, 'title')[0] ?? ref,
        type: all(row, 'type')[0] ?? '',
        status: all(row, 'status')[0] ?? '',
        ...(group === undefined ? {} : { group }),
        ...(parent === undefined ? {} : { parent }),
        body: wikiToMarkdown(all(row, 'body')[0] ?? ''),
        ...(dueDate === undefined ? {} : { dueDate }),
        labels: [...new Set(all(row, 'labels'))],
        ...(assignee === undefined ? {} : { assignee }),
        comments: all(row, 'comments').map((c) => {
          // "<when>;<who's id>;<text>", where the text may hold more of them.
          const parts = /^([^;]*);([^;]*);([\s\S]*)$/.exec(c)
          if (parts === null) return { body: wikiToMarkdown(c) }
          const [, when = '', who = '', body = ''] = parts
          const by = nameOf.get(who)
          const on = exportedDay(when)
          return {
            ...(by === undefined ? {} : { by }),
            ...(on === undefined ? {} : { on }),
            body: wikiToMarkdown(body),
          }
        }),
        ...custom.reduce<{ estimate?: number }>((found, [i, name]) => {
          const value = row[i]?.trim() ?? ''
          return STORY_POINTS.test(name) && value !== '' && Number(value) >= 0
            ? { estimate: Number(value) }
            : found
        }, {}),
        fields: Object.fromEntries(
          custom.flatMap(([i, name]) => {
            const value = row[i]?.trim() ?? ''
            return STORY_POINTS.test(name) || value === '' || value === '{}' ? [] : [[name, value]]
          }),
        ),
      },
    ]
  })
  return { issues, missing, unread }
}
