// Rows for a spreadsheet, the header first: as a file, or as text to paste into one.

const quoted = (cell: string) => (/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)

// With a byte order mark, so Excel reads it as UTF-8 and names in Chinese stay whole.
export const toCsv = (rows: readonly string[][]): string =>
  `\uFEFF${rows.map((r) => r.map(quoted).join(',')).join('\r\n')}\r\n`

// Tab-separated, as a spreadsheet splits a paste into columns; a tab or line break inside a
// cell would split it too, so it becomes a space.
export const toTsv = (rows: readonly string[][]): string =>
  rows.map((r) => r.map((c) => c.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n')
