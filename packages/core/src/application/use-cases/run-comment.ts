import type { Rule, RunExit } from '../../domain/rule'
import { runReport, type CancelReason, type Run } from '../../domain/run'

const WHY: Record<Exclude<CancelReason, 'hold' | 'moved'>, string> = {
  stop: 'a person pressed Stop',
  pause: 'the engine was paused with every run stopped',
}

// What the engine writes on the item or task of a Run a person ended.
export function cancelledComment(rule: Rule, run: Run, exit: RunExit): string {
  const by = run.cancelRequestedBy ?? 'stop'
  const task = run.target !== run.item
  const why =
    by === 'hold'
      ? `${task ? 'its' : 'the'} item was put on hold`
      : by === 'moved'
        ? `${task ? 'it or its item' : 'the item'} was moved while it ran`
        : WHY[by]
  return [
    `${runReport(rule.id, run.attempt)} \`cancelled\`, ${why}. The engine moved nothing.`,
    ...said(run, exit),
  ].join('\n')
}

// What it writes on the item or task of a Run that ended by itself: where that went, why, what
// the agent said, what its CLI refused it, and the end of the log when it died or never reported.
export function endedComment(
  rule: Rule,
  run: Run,
  exit: RunExit,
  end: { outcome: string; went: string; reason: string | undefined; logTail: string },
): string {
  const { outcome, went, reason, logTail } = end
  const lines = [`${runReport(rule.id, run.attempt)} \`${outcome}\`. ${went}`]
  if (reason !== undefined) lines.push(`Why: ${reason}.`)
  lines.push(...said(run, exit))
  // So a person sees what to allow (D107).
  if (exit.denials !== undefined && exit.denials.length > 0)
    lines.push(
      '',
      'Refused by its CLI:',
      ...exit.denials.map((d) => {
        const command = (d.input as { command?: unknown } | null)?.command
        return `- ${d.tool}${typeof command === 'string' ? `: \`${command}\`` : ''}`
      }),
    )
  if ((exit.code !== 0 || run.verdict === undefined) && logTail.trim() !== '')
    lines.push('', 'The end of the log:', '', '```', logTail.trimEnd(), '```')
  return lines.join('\n')
}

const said = (run: Run, exit: RunExit): string[] => [
  ...(exit.notes ?? []).map((note) => `Note: ${note}`),
  ...(run.summary === undefined || run.summary === '' ? [] : ['', run.summary]),
]
