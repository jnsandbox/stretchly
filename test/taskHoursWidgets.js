import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { JSDOM } from 'jsdom'

let drawBreakDayLines
let drawDayTotal

describe('break window day line', () => {
  beforeAll(async () => {
    const { window } = new JSDOM('')
    vi.stubGlobal('window', window)
    vi.stubGlobal('document', window.document)
    ;({ drawBreakDayLines, drawDayTotal } = await import('../app/utils/taskHoursWidgets.js'))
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

describe('day total warnings', () => {
  beforeAll(() => {
    const { window } = new JSDOM('')
    vi.stubGlobal('window', window)
    vi.stubGlobal('document', window.document)
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  function drawnWarnings (dayTotalParts, tasks) {
    const container = document.createElement('div')
    const dayTotal = {
      incomplete: false,
      estimated: false,
      spanDuration: '4h 0m',
      leftOutDuration: '0m',
      notWorkDuration: '0m',
      workDuration: '4h 0m',
      bookedHours: 4,
      handSetAndCallsExceed: false,
      noTaskHours: 0,
      ...dayTotalParts
    }
    drawDayTotal(container, { dayTotal, breaks: null, tasks, estimated: { start: null, end: null }, isToday: false })
    return [...container.querySelectorAll('.warning')].map(warning => warning.textContent)
  }

  it('says how many hours no task picked for an entry takes and what to do', () => {
    expect(drawnWarnings({ noTaskHours: 1.5 }, [{ handSetHours: null }])).toEqual([
      '1.50 h of the day is not booked to any task, because no task picked for an entry had focus outside calls. Pick a task for an entry, or type the hours into Booked.'
    ])
  })

  it('names the tasks without typed hours when the day has typed hours', () => {
    expect(drawnWarnings({ noTaskHours: 1.5 }, [{ handSetHours: 2.5 }])).toEqual([
      '1.50 h of the day is not booked to any task, because no task without typed hours had focus outside calls. Pick a task for an entry, or type the hours into Booked.'
    ])
  })

  it('warns when typed hours and calls exceed the day total', () => {
    expect(drawnWarnings({ handSetAndCallsExceed: true }, [{ handSetHours: 5 }])).toEqual([
      'Typed hours and calls add up to more than the day total, so the other tasks get nothing.'
    ])
  })

  it('warns about nothing when every hour goes to a task', () => {
    expect(drawnWarnings({}, [{ handSetHours: null }])).toEqual([])
  })
})
