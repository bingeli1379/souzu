import { describe, expect, it } from 'vite-plus/test'
import {
  estimateLabel,
  estimateSteps,
  parseSteps,
  pointsFrom,
  readScale,
  stepsText,
} from './estimate'

describe('estimates (D236)', () => {
  const sizes = estimateSteps('sizes')

  it('names the points a scale has a name for, and gives the number of any other', () => {
    expect(estimateLabel(3, sizes)).toBe('M')
    expect(estimateLabel(4, sizes)).toBe('4')
    expect(estimateLabel(3, estimateSteps(undefined))).toBe('3')
  })

  it('reads a name in any case, or a number', () => {
    expect(pointsFrom('xl', sizes)).toBe(8)
    expect(pointsFrom('0.5', sizes)).toBe(0.5)
    expect(pointsFrom(13, sizes)).toBe(13)
    for (const wrong of ['huge', '', '-1', '1001']) expect(pointsFrom(wrong, sizes)).toBeUndefined()
  })

  it('takes a scale of one’s own as typed, smallest first', () => {
    const steps = parseSteps('L=8, S=1，M = 3')
    expect(steps).toEqual([
      { label: 'S', points: 1 },
      { label: 'M', points: 3 },
      { label: 'L', points: 8 },
    ])
    expect(stepsText(steps as never)).toBe('S=1, M=3, L=8')
    expect(stepsText(parseSteps('4, 1, 2') as never)).toBe('1, 2, 4')
  })

  it('says what is wrong with one', () => {
    expect(parseSteps('S, M')).toMatch(/S needs its points/)
    expect(parseSteps('S=')).toMatch(/S needs its points/)
    expect(parseSteps('S=1, s=2')).toMatch(/same name/)
    expect(parseSteps('S=1, M=1')).toMatch(/same points/)
    expect(parseSteps(' ')).toMatch(/1 to 20/)
    expect(readScale(7)).toMatch(/points, sizes, off/)
    expect(readScale([{ label: 'S' }])).toMatch(/S needs its points/)
  })

  it('keeps the default as nothing', () => {
    expect(readScale('points')).toEqual({})
    expect(readScale('sizes')).toEqual({ scale: 'sizes' })
    expect(estimateSteps('off')).toEqual([])
  })
})
