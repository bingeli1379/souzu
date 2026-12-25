import type { Clock } from '@souzu/core'

// A row or document's value for one optional field: the field only when it holds a string.
export const optional = <K extends string>(key: K, value: unknown): Partial<Record<K, string>> =>
  typeof value === 'string' ? ({ [key]: value } as Record<K, string>) : {}

// When a lease taken now for this many seconds runs out.
export const later = (clock: Clock, seconds: number): string =>
  new Date(clock.now().getTime() + seconds * 1000).toISOString()
