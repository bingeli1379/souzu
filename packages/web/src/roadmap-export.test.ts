import { describe, expect, it } from 'vite-plus/test'
import { roadmapRows, toHtml, type ExportedRoadmap } from './roadmap-export'
import { toCsv, toTsv } from './spreadsheet'

const map: ExportedRoadmap = {
  settings: {
    phaseTypes: [
      { id: 'research', name: 'Research', colour: 'cyan' },
      { id: 'dev', name: 'Dev', colour: 'indigo' },
    ],
    tags: ['MVP', 'MMP'],
    counted: 'dev',
    holidays: [{ name: 'New Year', start: '2026-12-31', end: '2027-01-02' }],
    categories: [{ id: 'c1', name: 'User Journey' }],
  },
  epics: [
    {
      ref: 'EPIC-1',
      title: 'SMS, "fast"',
      tag: 'MVP',
      category: 'c1',
      phases: [
        { type: 'research', start: '2026-12-07', end: '2026-12-18' },
        { type: 'dev', start: '2026-12-21', end: '2027-01-08' },
      ],
    },
    { ref: 'EPIC-2', title: '<Permission>\tlater', phases: [] },
  ],
}

describe('the roadmap exports (D210)', () => {
  it('has a row per phase, and one with the phase blank for an epic without', () => {
    expect(roadmapRows(map)).toEqual([
      ['Category', 'Epic', 'Title', 'Tag', 'Phase', 'Start', 'End'],
      ['User Journey', 'EPIC-1', 'SMS, "fast"', 'MVP', 'Research', '2026-12-07', '2026-12-18'],
      ['User Journey', 'EPIC-1', 'SMS, "fast"', 'MVP', 'Dev', '2026-12-21', '2027-01-08'],
      ['', 'EPIC-2', '<Permission>\tlater', '', '', '', ''],
    ])
  })

  it('quotes what a CSV cell needs, and keeps a tab out of a pasted cell', () => {
    const csv = toCsv(roadmapRows(map))
    expect(csv.startsWith('\uFEFFCategory,Epic,Title,Tag,Phase,Start,End\r\n')).toBe(true)
    expect(csv).toContain('User Journey,EPIC-1,"SMS, ""fast""",MVP,Research,2026-12-07,2026-12-18')
    const tsv = toTsv(roadmapRows(map)).split('\n')
    expect(tsv[0]).toBe('Category\tEpic\tTitle\tTag\tPhase\tStart\tEnd')
    expect(tsv[3]?.split('\t')).toEqual(['', 'EPIC-2', '<Permission> later', '', '', '', ''])
  })

  it('draws a page of its own: bars where they fall, today, holidays and the count', () => {
    const html = toHtml(map, 'week', '2026-12-25')
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(html).toContain('<title>Roadmap</title>')
    expect(html).toContain('&lt;Permission&gt;')
    expect(html).not.toContain('<Permission>')
    expect(html).toMatch(/class="bar" title="Dev: 2026-12-21 – 2027-01-08"[^>]*background:#6366f1/)
    expect(html).toContain('class="col now"')
    // Placed in shares of the axis, so it fills the window.
    expect(html).toContain('left:calc(var(--names) + (100% - var(--names)) * ')
    expect(html).toContain('class="holiday" title="New Year"')
    // Holidays are named above the rows, and today is a line on its own day.
    expect(html).toMatch(/class="(flag|dot)" title="New Year \(2026-12-31 – 2027-01-02\)"/)
    expect(html).toMatch(/class="now-label" style="left:calc\(var\(--names\)[^"]*">Today</)
    expect(html).toMatch(/class="today" style="left:calc\(var\(--names\)/)
    expect(html).toContain('Dev at once')
    // MVP is the first tag, in the first colour.
    expect(html).toContain('<span class="tag" style="background:#ede9fe;color:#5b21b6">MVP</span>')
    expect(html).not.toMatch(/<script|https?:\/\//)
  })

  it('names a short holiday over its days, wider than them, and still hatches them', () => {
    const html = toHtml(map, 'quarter', '2026-12-25')
    expect(html).toContain('class="holiday" title="New Year"')
    // Three days of a quarter are narrower than the name: it is written out anyway, centred.
    expect(html).toContain('class="flag" title="New Year (2026-12-31 – 2027-01-02)"')
    expect(html).not.toContain('class="dot"')
  })
})
