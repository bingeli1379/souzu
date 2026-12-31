import { describe, expect, it } from 'vite-plus/test'
import { NotFound } from '../not-found'
import { wrapUp } from './wrap-up'

describe('wrapUp (D244)', () => {
  it('writes the rest when one is refused, and only that one again', async () => {
    const written: string[] = []
    let down = true
    const all = wrapUp([
      async () => {
        if (down) throw new Error('no')
        written.push('task')
      },
      async () => written.push('report'),
    ])
    await expect(all()).rejects.toThrow('no')
    expect(written).toEqual(['report'])
    down = false
    await all()
    await all()
    expect(written).toEqual(['report', 'task'])
  })

  it('has nothing left to write on what is gone from the tracker (D153)', async () => {
    let asked = 0
    const all = wrapUp([
      () => {
        asked++
        return Promise.reject(new NotFound('X-1 does not exist'))
      },
    ])
    await all()
    await all()
    expect(asked).toBe(1)
  })
})
