// What a souzu MCP tool answers: the value as JSON text, null for nothing.
export const json = (value: unknown): { content: { type: 'text'; text: string }[] } => ({
  content: [{ type: 'text', text: JSON.stringify(value ?? null, null, 2) }],
})
