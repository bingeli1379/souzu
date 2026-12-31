import { describe, expect, it } from 'vite-plus/test'
import { exportedDay, parseCsv, readJiraExport } from './jira-export'
import { JIRA_EXPORT } from '../testing/jira-export'
import { wikiToMarkdown } from './jira-wiki'

describe('a Jira export (D229)', () => {
  it('reads a real one: refs, parents, labels in columns of one name, due day and comments', () => {
    const { issues, missing, unread } = readJiraExport(JIRA_EXPORT)
    expect([missing, unread]).toEqual([[], 0])
    expect(issues.map((i) => [i.ref, i.title, i.type, i.group, i.parent])).toEqual([
      ['KAN-11022', 'EXPORT epic, "帳務"', '大型工作', 'to-do', undefined],
      ['KAN-11023', 'EXPORT rich, "quoted"', '故事', 'to-do', 'KAN-11022'],
      ['KAN-11024', 'EXPORT sub', 'Subtask', 'to-do', 'KAN-11023'],
    ])
    expect(issues[1]).toMatchObject({
      status: '待辦事項',
      dueDate: '2026-12-31',
      labels: ['cat:Growth', 'MVP'],
      fields: { QQ: '* works on phone' },
      comments: [
        { by: 'Amy Lin', on: '2026-12-28', body: 'first **comment**' },
        { by: 'Amy Lin', on: '2026-12-28', body: 'second; with semicolon' },
      ],
    })
    expect(issues[1]?.body).toBe(
      [
        '## 目標',
        '',
        'a **bold** *italic* ~~gone~~ `npm run x_y` [site](https://example.com/a?b=1) 2 * 3 * 4 snake_case_name a-b-c',
        '',
        'first  ',
        'second',
        '',
        '- one',
        '  - one a',
        '- two',
        '',
        '1. step 1',
        '   - mixed',
        '1. step 2',
        '',
        '```javascript',
        'const a = "*x*"',
        '# not a list',
        '```',
        '',
        '> quoted',
        '',
        '---',
        '',
        '| H1 | H2 |',
        '| --- | --- |',
        '| c1 | c2 |',
      ].join('\n'),
    )
  })

  it('takes the story points as the estimate, under either name, not as text (D236)', () => {
    const { issues } = readJiraExport(
      'Summary,Issue key,Issue id,Issue Type,Status,Custom field (Story Points),自訂欄位 (Story point estimate)\n' +
        'a,K-1,1,Story,To Do,3.0,\nb,K-2,2,Story,To Do,,0.5\nc,K-3,3,Story,To Do,,\n',
    )
    expect(issues.map((i) => [i.estimate, i.fields])).toEqual([
      [3, {}],
      [0.5, {}],
      [undefined, {}],
    ])
  })

  it('reads the English names, and says what a file that is no export lacks', () => {
    const { issues } = readJiraExport(
      'Summary,Issue key,Issue id,Issue Type,Status,Due date,Parent\n' +
        'Up,CDPP-1,10,Epic,Done,,\nDown,CDPP-2,11,Story,Review,3/Jan/27 12:00 AM,10\n',
    )
    expect(issues[1]).toMatchObject({ ref: 'CDPP-2', dueDate: '2027-01-03', parent: 'CDPP-1' })
    expect(readJiraExport('Summary,Name\na,b\n').missing).toEqual([
      'Issue key',
      'Issue Type',
      'Status',
    ])
  })

  it('takes cells with quotes and new lines, and days in each form', () => {
    expect(parseCsv('\uFEFFa,"b ""c"", d"\r\n"x\ny",\n')).toEqual([
      ['a', 'b "c", d'],
      ['x\ny', ''],
    ])
    expect(
      ['25/十二月/26 6:26 下午', '7/May/2027', '2027-01-02 10:00', '5/12/26'].map(exportedDay),
    ).toEqual(['2026-12-25', '2027-05-07', '2027-01-02', undefined])
  })

  it('leaves alone what only looks like marks', () => {
    expect(wikiToMarkdown('會員{*}分級{*}規則 {{*x*}} [~accountid:7] !a.png|width=2!')).toBe(
      '會員**分級**規則 `*x*` @7 (image: a.png)',
    )
    expect(wikiToMarkdown('-1 to -5, a * b, {unknown}')).toBe('-1 to -5, a * b, {unknown}')
  })

  it('keeps the blank lines inside code, and one between paragraphs', () => {
    expect(wikiToMarkdown('a\n\n\n\n{code}\nx\n\n\ny\n{code}')).toBe('a\n\n```\nx\n\n\ny\n```')
  })

  it('keeps code in the text of a link, and is not confused by a NUL in the file', () => {
    expect(wikiToMarkdown('see [{{pnpm dev}}|https://x.io] now')).toBe(
      'see [`pnpm dev`](https://x.io) now',
    )
    expect(wikiToMarkdown('{{\u00000\u0000}}')).toBe('`0`')
  })
})
