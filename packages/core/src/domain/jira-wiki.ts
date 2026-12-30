// The text of a Jira export is Jira's own markup, not markdown: "h2. ", "*bold*", "{code}".
// What an export of Jira Cloud holds, seen on 2026-12-28 (D229); markup it does not know stays
// as it is, so no words are lost.
export function wikiToMarkdown(wiki: string): string {
  const kept: string[] = []
  // Out of reach of every rule below, put back last.
  const keep = (text: string): string => `\u0000${kept.push(text) - 1}\u0000`
  const fenced = (code: string, language = ''): string =>
    `\n${keep(`\`\`\`${language}\n${code.replace(/^\n|\n$/g, '')}\n\`\`\``)}\n`

  // What was kept may hold something kept before it, as code in the text of a link.
  const restore = (s: string): string =>
    s.replace(/\u0000(\d+)\u0000/g, (_, i) => restore(kept[Number(i)] ?? ''))

  const text = wiki
    // One in the text itself would be taken for a mark of ours.
    .replaceAll('\u0000', '')
    .replace(/\r\n?/g, '\n')
    .replace(/\{code(?::([^}]*))?\}([\s\S]*?)\{code\}/g, (_, options: string | undefined, code) =>
      fenced(String(code), /^[\w+#-]+(?=\||$)/.exec(options ?? '')?.[0]),
    )
    .replace(/\{noformat\}([\s\S]*?)\{noformat\}/g, (_, code) => fenced(String(code)))
    .replace(/\{\{([^\n]+?)\}\}/g, (_, code) => keep(`\`${String(code)}\``))
    .replace(/\{(?:color|panel)(?::[^}]*)?\}/g, '')
    .replace(
      /\{quote\}([\s\S]*?)\{quote\}/g,
      (_, quoted) =>
        `\n${String(quoted)
          .trim()
          .split('\n')
          .map((l) => `bq. ${l}`)
          .join('\n')}\n`,
    )

  const out: string[] = []
  let table = false
  let plain = false
  for (const line of text.split('\n')) {
    const row = /^\s*\|(.*)\|\s*$/.exec(line)
    if (row !== null) {
      const heads = line.trim().startsWith('||')
      const cells = line
        .trim()
        .replace(/^\|+|\|+$/g, '')
        .split(heads ? '||' : '|')
        .map((c) => inline(c.trim(), keep))
      if (!table) {
        out.push('', `| ${(heads ? cells : cells.map(() => '')).join(' | ')} |`)
        out.push(`| ${cells.map(() => '---').join(' | ')} |`)
      }
      if (table || !heads) out.push(`| ${cells.join(' | ')} |`)
      table = true
      plain = false
      continue
    }
    table = false
    const heading = /^\s*h([1-6])\.\s+(.*)$/.exec(line)
    const quote = /^\s*bq\.\s?(.*)$/.exec(line)
    const list = /^\s*([*#-]+)\s+(.*)$/.exec(line)
    if (heading !== null) out.push(`${'#'.repeat(Number(heading[1]))} ${inline(heading[2]!, keep)}`)
    else if (quote !== null) out.push(`> ${inline(quote[1]!, keep)}`)
    else if (/^\s*-{4,}\s*$/.test(line)) out.push('---')
    else if (list !== null) {
      const marks = list[1]!.split('')
      const indent = marks.slice(0, -1).map((m) => (m === '#' ? '   ' : '  '))
      out.push(`${indent.join('')}${marks.at(-1) === '#' ? '1.' : '-'} ${inline(list[2]!, keep)}`)
    } else {
      // Jira breaks a line where the text does; markdown would join the two.
      if (plain && line.trim() !== '') out[out.length - 1] += '  '
      out.push(inline(line, keep))
      plain = line.trim() !== ''
      continue
    }
    plain = false
  }
  // Before the code is back in: blank lines are its own there.
  return restore(
    out
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  )
}

function inline(text: string, keep: (text: string) => string): string {
  // Only around whole words, or "2 * 3 * 4" and "a-b-c" would turn into marks. In the middle
  // of a word, as in Chinese, Jira writes {*}bold{*}.
  const mark = (s: string, of: string, as: string): string =>
    s
      .replace(new RegExp(`\\{\\${of}\\}(.+?)\\{\\${of}\\}`, 'g'), `${as}$1${as}`)
      .replace(
        new RegExp(
          `(^|[\\s([{"'>|,;:])\\${of}(\\S|\\S[^\\${of}\\n]*?\\S)\\${of}(?=$|[\\s)\\]}"'<|.,;:!?])`,
          'g',
        ),
        `$1${as}$2${as}`,
      )
  const linked = text
    .replace(/\[~(?:accountid:)?([^\]\n]+)\]/g, '@$1')
    .replace(/\[([^\]|\n]+)\|([^\]|\s]+)(?:\|[^\]\n]*)?\]/g, (_, label, url) =>
      keep(`[${String(label)}](${String(url)})`),
    )
    .replace(/\[((?:https?|mailto):[^\]|\s]+)\]/g, (_, url) => keep(`<${String(url)}>`))
    // The export names the file and does not hold it.
    .replace(/!([^\s!|]+\.\w{2,5})(?:\|[^!\n]*)?!/g, (_, file) => keep(`(image: ${String(file)})`))
  // Underscores first: bold brings asterisks of its own.
  return mark(mark(mark(linked, '-', '~~'), '_', '\u0001'), '*', '**').replace(/\u0001/g, '*')
}
