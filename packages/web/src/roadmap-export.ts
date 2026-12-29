import {
  addDays,
  columns,
  gatherHolidays,
  groupDots,
  overlaps,
  placeNames,
  span,
  x,
  type Unit,
} from './timeline'

// The roadmap as files to take elsewhere (D210): one row per phase for a spreadsheet, and a
// page drawn as the roadmap is, for people without Souzu.

export interface ExportedRoadmap {
  settings: {
    phaseTypes: { id: string; name: string; colour: string }[]
    tags: string[]
    counted: string
    holidays: { name: string; start: string; end: string }[]
    categories: { id: string; name: string }[]
  }
  epics: {
    ref: string
    title: string
    tag?: string
    category?: string
    phases: { type: string; start: string; end: string }[]
  }[]
}

const HEADER = ['Category', 'Epic', 'Title', 'Tag', 'Phase', 'Start', 'End']

// One row per phase, in roadmap order; an epic without phases gets one with the phase blank.
export function exportRows(map: ExportedRoadmap): string[][] {
  const category = (id: string | undefined) =>
    map.settings.categories.find((c) => c.id === id)?.name ?? ''
  const type = (id: string) => map.settings.phaseTypes.find((t) => t.id === id)?.name ?? id
  return map.epics.flatMap((e) => {
    const head = [category(e.category), e.ref, e.title, e.tag ?? '']
    return e.phases.length === 0
      ? [[...head, '', '', '']]
      : e.phases.map((p) => [...head, type(p.type), p.start, p.end])
  })
}

const quoted = (cell: string) => (/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)

// With a byte order mark, so Excel reads it as UTF-8 and names in Chinese stay whole.
export const toCsv = (map: ExportedRoadmap): string =>
  `\uFEFF${[HEADER, ...exportRows(map)].map((r) => r.map(quoted).join(',')).join('\r\n')}\r\n`

// Tab-separated, as a spreadsheet splits a paste into columns; a tab or line break inside a
// cell would split it too, so it becomes a space.
export const toTsv = (map: ExportedRoadmap): string =>
  [HEADER, ...exportRows(map)]
    .map((r) => r.map((c) => c.replace(/[\t\r\n]+/g, ' ')).join('\t'))
    .join('\n')

const HEX: Record<string, string> = {
  cyan: '#06b6d4',
  amber: '#fbbf24',
  indigo: '#6366f1',
  emerald: '#10b981',
  rose: '#f43f5e',
  violet: '#8b5cf6',
  lime: '#a3e635',
  sky: '#0ea5e9',
}
const DARK_TEXT = new Set(['amber', 'lime'])
// A tag's colour by its place in the list, as epic.ts's soft set on the page: background, text.
const TAG_HEX: [string, string][] = [
  ['#ede9fe', '#5b21b6'],
  ['#e0f2fe', '#075985'],
  ['#d1fae5', '#065f46'],
  ['#fef3c7', '#92400e'],
  ['#ffe4e6', '#9f1239'],
  ['#ecfccb', '#3f6212'],
]
const tagStyle = (tags: readonly string[], tag: string) => {
  const [bg, ink] = TAG_HEX[Math.max(0, tags.indexOf(tag)) % TAG_HEX.length] ?? [
    '#f3f4f6',
    '#4b5563',
  ]
  return `background:${bg};color:${ink}`
}

const escaped = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

// A page that needs nothing else, drawn on the unit picked: categories, bars, today, holidays
// and the count of the bottom row, as the roadmap shows them. It fills the window, and scrolls
// sideways once the window is narrower than the roadmap's own width, the names staying put. A
// phone gets the narrower names of the roadmap on a phone, and opens at today: the line of
// today is something to snap to for a moment and then no more, as a mail client may refuse a file
// with a script in it.
export function toHtml(map: ExportedRoadmap, unit: Unit, today: string): string {
  const title = 'Roadmap'
  const planned = map.epics.flatMap((e) => e.phases.flatMap((p) => [p.start, p.end]))
  const cols = columns(today, planned, unit)
  const width = (cols.at(-1)?.left ?? 0) + (cols.at(-1)?.width ?? 0)
  const type = (id: string) => map.settings.phaseTypes.find((t) => t.id === id)
  const now = cols.find((c) => c.start <= today && today <= c.end)
  const counted = type(map.settings.counted)
  const groups = [
    ...map.settings.categories.map((c) => ({
      name: c.name,
      epics: map.epics.filter((e) => e.category === c.id),
    })),
    { name: 'No category', epics: map.epics.filter((e) => e.category === undefined) },
  ].filter((g) => g.epics.length > 0)

  // As shares of the axis, so the page fills whatever window opens it.
  const share = (px: number) => (width === 0 ? 0 : px / width).toFixed(6)
  const at = (left: number, w: number) =>
    `left:calc(var(--names) + (100% - var(--names)) * ${share(left)});width:calc((100% - var(--names)) * ${share(w)})`
  const header = cols
    .map(
      (c) =>
        `<div class="col${c === now ? ' now' : ''}" style="${at(c.left, c.width)}">${escaped(c.label)}</div>`,
    )
    .join('')
  const bars = (phases: ExportedRoadmap['epics'][number]['phases']) =>
    phases
      .map((p) => {
        const t = type(p.type)
        const s = span(cols, p.start, p.end)
        const colour = t === undefined ? '#9ca3af' : (HEX[t.colour] ?? '#9ca3af')
        const ink = t !== undefined && DARK_TEXT.has(t.colour) ? '#1f2937' : '#fff'
        const name = escaped(t?.name ?? p.type)
        return `<div class="bar" title="${name}: ${p.start} – ${p.end}" style="${at(s.left, s.width)};background:${colour};color:${ink}"><span>${name}</span></div>`
      })
      .join('')
  const rows = groups
    .map(
      (g) =>
        `<div class="row group"><div class="name"><span class="text">${escaped(g.name)}</span></div></div>` +
        g.epics
          .map(
            (e) =>
              `<div class="row"><div class="name" title="${escaped(e.title)}"><span class="text">${escaped(e.title)}</span>${e.tag === undefined ? '' : ` <span class="tag" style="${tagStyle(map.settings.tags, e.tag)}">${escaped(e.tag)}</span>`}</div>${bars(e.phases)}</div>`,
          )
          .join(''),
    )
    .join('')
  const count = counted
    ? `<div class="row count"><div class="name">${escaped(counted.name)} at once</div>${cols
        .map((c) => {
          const n = map.epics.filter((e) =>
            e.phases.some((p) => p.type === counted.id && overlaps(p, c)),
          ).length
          return `<div class="cell${n === 0 ? ' zero' : ''}" style="${at(c.left, c.width)}">${n}</div>`
        })
        .join('')}</div>`
    : ''
  // At least 3px, so a single day still shows on a quarter.
  const spans = map.settings.holidays.map((h) => {
    const s = span(cols, h.start, h.end)
    return { ...h, left: s.left, width: Math.max(3, s.width) }
  })
  // Hatched one by one; named above as the roadmap does, those too close gathered into one.
  const fallen = placeNames(gatherHolidays(spans, 24), width, 10, 8)
  const shades = spans
    .map((h) => ({ ...h, style: at(h.left, h.width) }))
    .map((h) => `<div class="holiday" title="${escaped(h.name)}" style="${h.style}"></div>`)
    .join('')
  // The middle of today's own day: a month or a quarter column is too wide to say which.
  const todayAt =
    now === undefined
      ? undefined
      : (() => {
          const left = x(cols, today)
          return left + (x(cols, addDays(today, 1)) - left) / 2
        })()
  const line = (px: number) => `left:calc(var(--names) + (100% - var(--names)) * ${share(px)})`
  // The holidays a mark stands for, one a line.
  const named = (marks: readonly { members: { name: string; start: string; end: string }[] }[]) =>
    marks
      .flatMap((m) => m.members)
      .map((h) => `${h.name} (${h.start} – ${h.end})`)
      .join('\n')
  const flags = fallen
    .filter((h) => h.label !== undefined)
    .map(
      (h) =>
        `<div class="flag" title="${escaped(named([h]))}" style="${h.label === undefined ? '' : at(h.label.left, h.label.width)}">${escaped(h.name)}</div>`,
    )
  // Dots that touch are one, naming them all.
  const dots = groupDots(
    fallen.filter((h) => h.label === undefined),
    8,
  ).map(
    (d) => `<div class="dot" title="${escaped(named(d.members))}" style="${line(d.middle)}"></div>`,
  )
  const marks = `<div class="mark"><div class="name"></div>${[...flags, ...dots].join('')}${todayAt === undefined ? '' : `<div class="now-label" style="${line(todayAt)}">Today</div>`}</div>`
  const todayLine =
    todayAt === undefined ? '' : `<div class="today" style="${line(todayAt)}"></div>`
  const holidays =
    map.settings.holidays.length === 0
      ? ''
      : `<p class="note">Holidays: ${map.settings.holidays
          .map((h) => `${escaped(h.name)} (${h.start} – ${h.end})`)
          .join(' · ')}</p>`

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escaped(title)}</title>
<style>
*{box-sizing:border-box}
:root{--names:256px}
body{font:13px system-ui,sans-serif;color:#1f2937;margin:24px}
h1{font-size:18px;margin:0 0 4px}
.sub{color:#6b7280;margin:0 0 16px}
.box{border:1px solid #e5e7eb;border-radius:8px;overflow-x:auto;scroll-snap-type:x mandatory}
.map{position:relative;min-width:calc(var(--names) + ${width}px)}
.head,.row{position:relative;height:36px;border-bottom:1px solid #e5e7eb}
.head,.mark,.count{z-index:3}
.head{height:32px;background:#f9fafb}
.name{position:sticky;left:0;height:calc(100% + 1px);width:var(--names);padding:0 12px;display:flex;align-items:center;gap:6px;border:solid #e5e7eb;border-width:0 1px 1px 0;background:#fff;z-index:2}
.text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.head .name{background:#f9fafb;color:#6b7280;font-size:12px}
.group{height:30px;background:#f3f4f6}
.group .name{background:#f3f4f6;font-weight:600}
.col{position:absolute;top:0;bottom:0;padding:0 6px;display:flex;align-items:center;border-left:1px solid #e5e7eb;color:#6b7280;font-size:12px;white-space:nowrap}
.col.now{color:#4f46e5;font-weight:600}
.bar{position:absolute;top:6px;bottom:6px;border-radius:4px;padding:0 6px;display:flex;align-items:center;font-size:12px;font-weight:500;overflow:hidden;white-space:nowrap;z-index:1}
.bar span{min-width:0;overflow:hidden}
.tag{flex-shrink:0;border-radius:4px;padding:0 5px;font-size:11px;font-weight:500}
.count{height:32px;border-bottom:0;background:#fff}
.count .name{height:100%;border-bottom:0;color:#6b7280;font-size:12px}
.cell{position:absolute;top:0;bottom:0;display:flex;align-items:center;justify-content:center;font-weight:600}
.cell.zero{color:#d1d5db;font-weight:400}
.today{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:#4f46e5;z-index:1;scroll-margin-left:calc(var(--names) + 60px);animation:open .2s}
@keyframes open{from,to{scroll-snap-align:start}}
.holiday{position:absolute;top:0;bottom:0;background:repeating-linear-gradient(-45deg,rgba(148,163,184,.35) 0 2px,transparent 2px 7px)}
.mark{position:relative;height:32px;border-bottom:1px solid #e5e7eb;background:#f9fafb}
.mark .name{background:#f9fafb}
.flag{position:absolute;bottom:2px;height:14px;border-radius:2px;background:#e2e8f0;color:#334155;font-size:10px;line-height:14px;padding:0 4px;text-align:center;overflow:hidden;white-space:nowrap}
.dot{position:absolute;bottom:4px;width:8px;height:8px;margin-left:-4px;border-radius:50%;background:#94a3b8}
.now-label{position:absolute;top:0;transform:translateX(-50%);border-radius:4px;padding:0 4px;background:#4f46e5;color:#fff;font-size:10px;line-height:16px;font-weight:500;z-index:1}
.note{color:#6b7280;font-size:12px}
@media (max-width:639px){
:root{--names:136px}
body{margin:16px}
.row:not(.group,.count){height:40px}
.row:not(.group,.count) .text{font-size:12px;line-height:16px;white-space:normal;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.bar{top:8px;bottom:8px}
.tag{display:none}
}
@media print{.box{overflow:visible}}
</style>
</head>
<body>
<h1>${escaped(title)}</h1>
<p class="sub">By ${unit}, as of ${today}</p>
<div class="box"><div class="map">${shades}<div class="head"><div class="name">Epic / Category</div>${header}</div>${marks}${rows}${count}${todayLine}</div></div>
${holidays}
</body>
</html>
`
}
