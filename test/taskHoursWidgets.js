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

describe('Start field in Tasks and time', () => {
  let drawStart

  beforeAll(async () => {
    const { window } = new JSDOM('')
    vi.stubGlobal('window', window)
    vi.stubGlobal('document', window.document)
    drawStart = (await import('../app/utils/taskHoursWidgets.js')).drawStart
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  function drawnStart (result) {
    const container = document.createElement('div')
    const actions = { change: async (action) => action(), redraw: async () => true, confirmSaved: () => {} }
    drawStart(container, result, actions)
    return container
  }

  const todayWithoutStart = { date: '2026-12-10', start: null, firstInput: '08:01', estimated: { start: '08:01', end: '12:00' } }

  it('offers the first input as Start while Start is empty today', () => {
    const button = drawnStart(todayWithoutStart).querySelector('button')
    expect(button.textContent).toBe('Use 08:01')
  })

  it('stores the first input as Start through the same save and redraw as a typed Start', async () => {
    window.taskHours = { setStart: vi.fn(async () => {}) }
    const container = document.createElement('div')
    const redraws = []
    const actions = {
      change: async (action) => { await action(); redraws.push('after save') },
      redraw: async () => true,
      confirmSaved: () => {}
    }
    drawStart(container, todayWithoutStart, actions)
    container.querySelector('button').click()
    await vi.waitFor(() => expect(redraws).toEqual(['after save']))
    expect(window.taskHours.setStart).toHaveBeenCalledWith({ date: '2026-12-10', start: '08:01' })
  })

  it('offers no button once Start is typed', () => {
    const typed = { date: '2026-12-10', start: '08:01', firstInput: '08:01', estimated: { start: null, end: '12:00' } }
    expect(drawnStart(typed).querySelector('button')).toBeNull()
  })

  it('offers no button without a first input today', () => {
    const noInput = { date: '2026-12-10', start: null, firstInput: null, estimated: { start: null, end: '12:00' } }
    expect(drawnStart(noInput).querySelector('button')).toBeNull()
  })

  it('offers no button on an earlier day, where the first input is not an estimate', () => {
    const earlierDay = { date: '2026-12-09', start: null, firstInput: '07:40', estimated: { start: null, end: null } }
    expect(drawnStart(earlierDay).querySelector('button')).toBeNull()
  })
})
