import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { JSDOM } from 'jsdom'

let drawBreakDayLines

describe('break window day line', () => {
  beforeAll(async () => {
    const { window } = new JSDOM('')
    vi.stubGlobal('window', window)
    vi.stubGlobal('document', window.document)
    drawBreakDayLines = (await import('../app/utils/taskHoursWidgets.js')).drawBreakDayLines
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  function drawnLines (dayLines) {
    const container = document.createElement('div')
    container.textContent = 'left from an earlier draw'
    drawBreakDayLines(container, dayLines)
    return [...container.children].map(line => ({ text: line.textContent, counts: line.classList.contains('break-counts') }))
  }

  it('draws since when, how long so far, and the break counts as three lines, the counts set apart to be smaller', () => {
    expect(drawnLines({
      since: 'Today since 06:00',
      soFar: '10h 12m so far · 9h 5m without breaks >= 30min',
      breakCounts: '3 breaks taken · 1 postponed'
    })).toEqual([
      { text: 'Today since 06:00', counts: false },
      { text: '10h 12m so far · 9h 5m without breaks >= 30min', counts: false },
      { text: '3 breaks taken · 1 postponed', counts: true }
    ])
  })

  it('draws only the break counts with no Start known', () => {
    expect(drawnLines({ since: null, soFar: null, breakCounts: '0 breaks taken · 0 postponed' }))
      .toEqual([{ text: '0 breaks taken · 0 postponed', counts: true }])
  })
})
