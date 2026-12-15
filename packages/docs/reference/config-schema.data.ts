import { defineLoader } from 'vitepress'
import { configJsonSchema } from '../../server/src/config'

export interface ConfigField {
  key: string
  type: string
  required: boolean
  constraint: string
  description: string
}

declare const data: ConfigField[]
export { data }

interface Node {
  type?: string
  description?: string
  const?: unknown
  format?: string
  pattern?: string
  minimum?: number
  maximum?: number
  properties?: Record<string, Node>
  required?: string[]
  anyOf?: Node[]
}

function typeOf(node: Node): string {
  if (node.anyOf !== undefined) return [...new Set(node.anyOf.map(typeOf))].join(' | ')
  if (node.type === 'integer') return 'number'
  return node.type ?? 'any'
}

function constraintOf(node: Node): string {
  const parts: string[] = []
  if (node.const !== undefined) parts.push(`= ${JSON.stringify(node.const)}`)
  if (node.minimum !== undefined && node.maximum !== undefined)
    parts.push(`${node.minimum}–${node.maximum}`)
  if (node.format === 'uri') parts.push('URL')
  if (node.pattern !== undefined) parts.push(`/${node.pattern}/`)
  for (const alt of node.anyOf ?? []) {
    const inner = constraintOf(alt)
    if (inner !== '') parts.push(inner)
  }
  return parts.join(', ')
}

function flatten(node: Node, prefix: string, rows: ConfigField[]): void {
  for (const [name, child] of Object.entries(node.properties ?? {})) {
    if (name === '$schema') continue
    const key = prefix === '' ? name : `${prefix}.${name}`
    rows.push({
      key,
      type: typeOf(child),
      required: node.required?.includes(name) === true,
      constraint: constraintOf(child),
      description: child.description ?? '',
    })
    flatten(child, key, rows)
  }
}

// Rendered from the schema the engine validates the file against, read from its source so a
// fresh checkout needs no build.
export default defineLoader({
  watch: ['../../server/src/config.ts'],
  load(): ConfigField[] {
    const rows: ConfigField[] = []
    flatten(configJsonSchema() as Node, '', rows)
    return rows
  },
})
