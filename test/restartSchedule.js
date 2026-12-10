import { expect } from 'vitest'
import { scheduleOnRestart } from '../app/utils/restartSchedule.js'
import defaultSettings from '../app/utils/defaultSettings'

const oneMinute = 60 * 1000
const startTime = Date.parse('2026-12-10T09:00:00.000Z')
const settings = { get: (key) => defaultSettings[key] }

function cyclePlace ({ breakNumber = 1, postponesNumber = 0, postponesOfCurrentBreak = 0 } = {}) {
  return { breakNumber, postponesNumber, postponesOfCurrentBreak }
}

// A saved schedule written at writtenAt with its next break due at nextBreak.dueAt; the
// break is a first Mini break with no postpones unless nextBreak says otherwise.
function savedAt (writtenAt, { dueAt, breakType = 'mini', keptBreak = null, ...counts }) {
  return {
    writtenAt: new Date(writtenAt).toISOString(),
    nextBreak: {
      dueAt: new Date(dueAt).toISOString(),
      breakType,
      cyclePlace: cyclePlace(counts),
      keptBreak
    },
    pause: null
  }
}

// A saved schedule written at writtenAt while paused until endsAt (null for no end), to
// resume with a first Mini break millisecondsLeft away.
function pausedAt (writtenAt, { endsAt, millisecondsLeft }) {
  return {
    writtenAt: new Date(writtenAt).toISOString(),
    nextBreak: null,
    pause: {
      endsAt: endsAt === null ? null : new Date(endsAt).toISOString(),
      resumesFrom: { millisecondsLeft, breakType: 'mini', cyclePlace: cyclePlace(), keptBreak: null }
    }
  }
}

describe('scheduleOnRestart', () => {
  it('starts a full interval when there is no saved schedule', () => {
    const decision = scheduleOnRestart({ savedSchedule: null, focusLogLines: [], settings, startTime })
    expect(decision.nextBreak).toBe(null)
  })

  it.each([
    ['holds no next break', { writtenAt: new Date(startTime).toISOString(), nextBreak: null }],
    ['has no time written', { ...savedAt(startTime, { dueAt: startTime }), writtenAt: 'soon' }],
    ['has a due time that is no time', { writtenAt: new Date(startTime).toISOString(), nextBreak: { ...savedAt(startTime, { dueAt: startTime }).nextBreak, dueAt: 'never' } }],
    ['has an unknown break kind', savedAt(startTime, { dueAt: startTime + oneMinute, breakType: 'coffee' })],
    ['is not a schedule', 'break-schedule']
  ])('starts a full interval when the saved schedule %s', (_, savedSchedule) => {
    const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
    expect(decision.nextBreak).toBe(null)
  })

  it('starts a full interval when the saved kind of break is now switched off', () => {
    const savedSchedule = savedAt(startTime - oneMinute, { dueAt: startTime + oneMinute, breakType: 'long', breakNumber: 3 })
    const longBreaksOff = { get: (key) => key === 'break' ? false : defaultSettings[key] }
    const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings: longBreaksOff, startTime })
    expect(decision.nextBreak).toBe(null)
  })

  // The planner works the kind out again from the cycle position after a warning or a postpone.
  it.each([
    ['breaks per Long break changed', 'mini', 3, { breakInterval: 2 }],
    ['Long breaks switched on with a Mini-only cycle position', 'mini', 0, { break: true }]
  ])('starts a full interval when the saved kind disagrees with its cycle position: %s', (_, breakType, breakNumber, changedSettings) => {
    const savedSchedule = savedAt(startTime - oneMinute, { dueAt: startTime + oneMinute, breakType, breakNumber })
    const settingsNow = { get: (key) => key in changedSettings ? changedSettings[key] : defaultSettings[key] }
    const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings: settingsNow, startTime })
    expect(decision.nextBreak).toBe(null)
  })

  it('keeps the next break\'s time, kind, cycle position and postpones after a quick restart', () => {
    const dueAt = startTime + 10 * oneMinute
    const savedSchedule = savedAt(startTime - oneMinute, {
      dueAt, breakType: 'long', breakNumber: 3, postponesNumber: 2, postponesOfCurrentBreak: 1
    })
    const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
    expect(decision.nextBreak).toEqual({
      dueAt, breakType: 'long', cyclePlace: cyclePlace({ breakNumber: 3, postponesNumber: 2, postponesOfCurrentBreak: 1 }), keptBreak: null
    })
  })

  // Default postpone times: 2 minutes for a Mini break, 5 for a Long one.
  it.each([
    ['mini', 1, 2 * oneMinute],
    ['long', 3, 5 * oneMinute]
  ])('brings an overdue %s break one postpone time after the start, using no postpone', (breakType, breakNumber, postponeTime) => {
    const savedSchedule = savedAt(startTime - 2 * oneMinute, {
      dueAt: startTime - oneMinute, breakType, breakNumber, postponesNumber: 1, postponesOfCurrentBreak: 1
    })
    const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
    expect(decision.nextBreak).toEqual({
      dueAt: startTime + postponeTime, breakType, cyclePlace: cyclePlace({ breakNumber, postponesNumber: 1, postponesOfCurrentBreak: 1 }), keptBreak: null
    })
  })

  // The natural-break time is 5 minutes by default.
  it('starts a full interval when closed for the natural-break time with no focus-log lines', () => {
    const savedSchedule = savedAt(startTime - 5 * oneMinute, { dueAt: startTime + 30 * oneMinute })
    const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
    expect(decision.nextBreak).toBe(null)
  })

  it('keeps the schedule when closed for under the natural-break time with no focus-log lines', () => {
    const dueAt = startTime + 30 * oneMinute
    const savedSchedule = savedAt(startTime - 5 * oneMinute + 1, { dueAt })
    const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
    expect(decision.nextBreak.dueAt).toBe(dueAt)
  })

  it('treats a break due exactly at the start as overdue', () => {
    const savedSchedule = savedAt(startTime - oneMinute, { dueAt: startTime })
    const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
    expect(decision.nextBreak.dueAt).toBe(startTime + 2 * oneMinute)
  })

  describe('when paused at quit', () => {
    it('carries on a pause whose end is after the start until that end', () => {
      const endsAt = startTime + 10 * oneMinute
      const savedSchedule = pausedAt(startTime - oneMinute, { endsAt, millisecondsLeft: 3 * oneMinute })
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
      expect(decision).toEqual({
        nextBreak: null,
        pause: { endsAt, resumesFrom: { millisecondsLeft: 3 * oneMinute, breakType: 'mini', cyclePlace: cyclePlace(), keptBreak: null } }
      })
    })

    it('stays paused when the pause has no end', () => {
      const savedSchedule = pausedAt(startTime - 2 * 60 * oneMinute, { endsAt: null, millisecondsLeft: 3 * oneMinute })
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
      expect(decision.nextBreak).toBe(null)
      expect(decision.pause.endsAt).toBe(null)
    })

    it('resumes a pause that ended while closed from its saved point at its end', () => {
      const endsAt = startTime - oneMinute
      const savedSchedule = pausedAt(startTime - 2 * oneMinute, { endsAt, millisecondsLeft: 3 * oneMinute })
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
      expect(decision).toEqual({
        nextBreak: { dueAt: endsAt + 3 * oneMinute, breakType: 'mini', cyclePlace: cyclePlace(), keptBreak: null },
        pause: null
      })
    })

    it('brings a break resumed before the start one postpone time after the start', () => {
      const savedSchedule = pausedAt(startTime - 4 * oneMinute, { endsAt: startTime - 3 * oneMinute, millisecondsLeft: oneMinute })
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime: startTime - oneMinute })
      expect(decision.nextBreak.dueAt).toBe(startTime + oneMinute)
    })

    it('leaves breaks to start over at the end of a pause that carries on past a closed time counted as a break', () => {
      const endsAt = startTime + 10 * oneMinute
      const savedSchedule = pausedAt(startTime - 5 * oneMinute, { endsAt, millisecondsLeft: 3 * oneMinute })
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
      expect(decision).toEqual({ nextBreak: null, pause: { endsAt, resumesFrom: null } })
    })
  })
})
