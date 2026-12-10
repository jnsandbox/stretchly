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

  const quietActions = { change: async (action) => action(), redraw: async () => true, confirmSaved: () => {} }

  function drawnStart (result, actions = quietActions) {
    const container = document.createElement('div')
    document.body.replaceChildren(container)
    drawStart(container, result, actions)
    return container
  }

  // What a browser does on a press: mousedown moves focus to the button unless prevented, then click.
  function pressAsABrowser (button) {
    const mousedown = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true })
    if (button.dispatchEvent(mousedown)) button.focus()
    button.click()
  }

  const todayWithoutStart = { date: '2026-12-10', start: null, firstInput: '08:01', estimated: { start: '08:01', end: '12:00' } }

  it('offers the first input as Start while Start is empty today', () => {
    const button = drawnStart(todayWithoutStart).querySelector('button')
    expect(button.textContent).toBe('Use 08:01')
  })

  it('stores the first input as Start through the same save and redraw as a typed Start', async () => {
    window.taskHours = { setStart: vi.fn(async () => {}) }
    const redraws = []
    const actions = { ...quietActions, change: async (action) => { await action(); redraws.push('after save') } }
    drawnStart(todayWithoutStart, actions).querySelector('button').click()
    await vi.waitFor(() => expect(redraws).toEqual(['after save']))
    expect(window.taskHours.setStart).toHaveBeenCalledWith({ date: '2026-12-10', start: '08:01' })
  })

  it('stores only the first input when pressed with half a time typed in Start', async () => {
    window.taskHours = { setStart: vi.fn(async () => {}) }
    const container = drawnStart(todayWithoutStart)
    const field = container.querySelector('input')
    field.focus()
    field.value = '8'
    pressAsABrowser(container.querySelector('button'))
    // The redraw removes the field, which blurs it.
    field.blur()
    await vi.waitFor(() => expect(window.taskHours.setStart).toHaveBeenCalled())
    expect(window.taskHours.setStart.mock.calls).toEqual([[{ date: '2026-12-10', start: '08:01' }]])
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
