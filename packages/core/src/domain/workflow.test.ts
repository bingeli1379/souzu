import { describe, expect, it } from 'vite-plus/test'
import { DEFAULT_WORKFLOW, STATION_COLOURS, freeColour, stationColours } from './workflow'

describe('station colours (D217)', () => {
  it('a station without one takes the first colour no other station wears', () => {
    expect(freeColour([])).toBe('red')
    expect(freeColour(['red', 'lime'])).toBe('sky')
  })

  it('once every colour is taken, the one worn least comes back', () => {
    expect(freeColour([...STATION_COLOURS, 'red', 'sky'])).toBe('lime')
  })

  it('keeps the colours given and hands out free ones in list order, none twice', () => {
    expect(stationColours([{}, { colour: 'red' }, {}, { colour: 'sky' }])).toEqual([
      'lime',
      'red',
      'fuchsia',
      'sky',
    ])
  })

  it('the default stations each wear their own', () => {
    const colours = DEFAULT_WORKFLOW.statuses.map((s) => s.colour)
    expect(new Set(colours).size).toBe(colours.length)
  })
})
