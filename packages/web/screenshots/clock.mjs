// Loaded into the engine with `node --import`: its clock reads what the file at
// SOUZU_DEMO_CLOCK holds, milliseconds to add to the real one. take.ts writes that file to play
// two months of work in a minute.
import { readFileSync } from 'node:fs'

const RealDate = globalThis.Date
const offset = () => Number(readFileSync(process.env.SOUZU_DEMO_CLOCK, 'utf8') || 0)

globalThis.Date = class extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + offset())
    else super(...args)
  }
  static now() {
    return RealDate.now() + offset()
  }
}
