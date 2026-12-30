import type { Failed } from '../application/apart'

// For a test where nothing should fail on its way: what does fails the test.
export const unfailing: Failed = (ref, e) => {
  throw e instanceof Error ? e : new Error(`${ref}: ${String(e)}`)
}
