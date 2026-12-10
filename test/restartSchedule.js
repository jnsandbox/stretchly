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

// A saved schedule written at writtenAt while paused until endsAt, to resume with a first
// Mini break millisecondsLeft away, or to start breaks over when millisecondsLeft is null.
function pausedAt (writtenAt, { endsAt, millisecondsLeft }) {
  return {
    writtenAt: new Date(writtenAt).toISOString(),
    nextBreak: null,
    pause: {
      endsAt: new Date(endsAt).toISOString(),
      resumesFrom: millisecondsLeft === null ? null : { millisecondsLeft, breakType: 'mini', cyclePlace: cyclePlace(), keptBreak: null }
    }
  }
}

function focusLine (time, event) {
  return { time: new Date(time).toISOString(), event }
}

// A saved Long break with postpones used, due well after the start, so a restart that keeps
// it and one that starts over give different answers.
function savedLongBreakClosedAt (closedAt) {
  return savedAt(closedAt, {
    dueAt: startTime + 40 * oneMinute, breakType: 'long', breakNumber: 3, postponesNumber: 2, postponesOfCurrentBreak: 1
  })
}

// Default settings: a Mini break every 10 minutes, so a fresh cycle's first break is a Mini
// break 10 minutes after the break ends.
function freshCycleAfter (breakEnd) {
  return { dueAt: breakEnd + 10 * oneMinute, breakType: 'mini', cyclePlace: cyclePlace(), keptBreak: null }
}

describe('scheduleOnRestart', () => {
  it('starts a full interval when there is no saved schedule', () => {
    const decision = scheduleOnRestart({ savedSchedule: null, focusLogLines: [], settings, startTime })
    expect(decision.nextBreak).toBe(null)
    expect(decision.closedTimeCountedAsBreak).toBe(false)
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
    expect(decision.closedTimeCountedAsBreak).toBe(true)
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

  describe('when idle, Do Not Disturb or an app exclusion cleared the schedule before Stretchly closed', () => {
    const closedAt = startTime - 60 * oneMinute
    const clearedSchedule = { writtenAt: new Date(closedAt).toISOString(), nextBreak: null, pause: null }

    it('records a break found in the focus log and starts the schedule over from its end', () => {
      const stretchEnd = startTime - 5 * oneMinute
      const focusLogLines = [focusLine(closedAt - 10 * oneMinute, 'idle_start'), focusLine(stretchEnd, 'idle_end')]
      const decision = scheduleOnRestart({ savedSchedule: clearedSchedule, focusLogLines, settings, startTime })
      expect(decision.nextBreak).toEqual(freshCycleAfter(stretchEnd))
      expect(decision.awayBreak).toEqual({ endedAt: stretchEnd, awayMilliseconds: 65 * oneMinute + 20 * 1000, cause: 'idle' })
    })

    it('brings the started-over first break one postpone time after the start when it came due while closed', () => {
      const stretchEnd = closedAt + 10 * oneMinute
      const focusLogLines = [focusLine(closedAt + oneMinute, 'lock'), focusLine(stretchEnd, 'unlock')]
      const decision = scheduleOnRestart({ savedSchedule: clearedSchedule, focusLogLines, settings, startTime })
      expect(decision.nextBreak).toEqual({ ...freshCycleAfter(stretchEnd), dueAt: startTime + 2 * oneMinute })
    })

    it('starts a full interval when the focus log shows no break', () => {
      const focusLogLines = [focusLine(closedAt + oneMinute, 'focus')]
      const decision = scheduleOnRestart({ savedSchedule: clearedSchedule, focusLogLines, settings, startTime })
      expect(decision.nextBreak).toBe(null)
      expect(decision.awayBreak).toBe(null)
    })
  })

  describe('when paused at quit', () => {
    it('carries on a pause whose end is after the start until that end', () => {
      const endsAt = startTime + 10 * oneMinute
      const savedSchedule = pausedAt(startTime - oneMinute, { endsAt, millisecondsLeft: 3 * oneMinute })
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
      expect(decision).toEqual({
        nextBreak: null,
        pause: { endsAt, resumesFrom: { millisecondsLeft: 3 * oneMinute, breakType: 'mini', cyclePlace: cyclePlace(), keptBreak: null } },
        awayBreak: null,
        closedTimeCountedAsBreak: false
      })
    })

    it('resumes a pause that ended while closed from its saved point at its end', () => {
      const endsAt = startTime - oneMinute
      const savedSchedule = pausedAt(startTime - 2 * oneMinute, { endsAt, millisecondsLeft: 3 * oneMinute })
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
      expect(decision).toEqual({
        nextBreak: { dueAt: endsAt + 3 * oneMinute, breakType: 'mini', cyclePlace: cyclePlace(), keptBreak: null },
        pause: null,
        awayBreak: null,
        closedTimeCountedAsBreak: false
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
      expect(decision).toEqual({ nextBreak: null, pause: { endsAt, resumesFrom: null }, awayBreak: null, closedTimeCountedAsBreak: true })
    })
  })

  describe('with a break taken during a pause', () => {
    const closedAt = startTime - 60 * oneMinute

    it('brings the first break one interval after the end of a pause set to start breaks over', () => {
      const endsAt = startTime - 3 * oneMinute
      const savedSchedule = pausedAt(startTime - 4 * oneMinute, { endsAt, millisecondsLeft: null })
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings, startTime })
      expect(decision.nextBreak).toEqual(freshCycleAfter(endsAt))
    })

    it('brings the first break one interval after the pause\'s end when a break is found in the focus log during it', () => {
      const endsAt = startTime - 3 * oneMinute
      const savedSchedule = pausedAt(closedAt, { endsAt, millisecondsLeft: 3 * oneMinute })
      const focusLogLines = [focusLine(closedAt + oneMinute, 'lock'), focusLine(closedAt + 20 * oneMinute, 'unlock')]
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines, settings, startTime })
      expect(decision.nextBreak).toEqual(freshCycleAfter(endsAt))
      expect(decision.awayBreak).toEqual({ endedAt: closedAt + 20 * oneMinute, awayMilliseconds: 19 * oneMinute, cause: 'lock' })
    })

    it('starts over from the end of a break found after the pause ended', () => {
      const endsAt = closedAt + 10 * oneMinute
      const savedSchedule = pausedAt(closedAt, { endsAt, millisecondsLeft: 3 * oneMinute })
      const stretchEnd = startTime - 5 * oneMinute
      const focusLogLines = [focusLine(stretchEnd - 10 * oneMinute, 'lock'), focusLine(stretchEnd, 'unlock')]
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines, settings, startTime })
      expect(decision.nextBreak).toEqual(freshCycleAfter(stretchEnd))
    })

    it('brings the started-over first break one postpone time after the start when it came due while closed', () => {
      const savedSchedule = pausedAt(closedAt, { endsAt: closedAt + 10 * oneMinute, millisecondsLeft: 3 * oneMinute })
      const focusLogLines = [focusLine(closedAt + oneMinute, 'lock'), focusLine(closedAt + 5 * oneMinute, 'unlock'), focusLine(startTime - oneMinute, 'focus')]
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines, settings, startTime })
      expect(decision.nextBreak).toEqual({ ...freshCycleAfter(closedAt + 10 * oneMinute), dueAt: startTime + 2 * oneMinute })
    })

    it('leaves breaks to start over at the end of a pause still running when a break is found during it', () => {
      const endsAt = startTime + 10 * oneMinute
      const savedSchedule = pausedAt(startTime - 20 * oneMinute, { endsAt, millisecondsLeft: 3 * oneMinute })
      const focusLogLines = [focusLine(startTime - 19 * oneMinute, 'lock'), focusLine(startTime - 10 * oneMinute, 'unlock')]
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines, settings, startTime })
      expect(decision.nextBreak).toBe(null)
      expect(decision.pause).toEqual({ endsAt, resumesFrom: null })
      expect(decision.awayBreak.endedAt).toBe(startTime - 10 * oneMinute)
    })
  })

  describe('with a break found in the focus log', () => {
    const closedAt = startTime - 60 * oneMinute

    it.each([
      ['idle', 'idle_start', 'idle_end', 20 * 1000],
      ['lock', 'lock', 'unlock', 0],
      ['suspend', 'suspend', 'resume', 0]
    ])('starts the schedule over from the end of a 5-minute %s stretch', (_, startEvent, endEvent, idleDelay) => {
      const stretchEnd = startTime - 5 * oneMinute
      const focusLogLines = [
        focusLine(stretchEnd - 5 * oneMinute + idleDelay, startEvent),
        focusLine(stretchEnd, endEvent)
      ]
      const decision = scheduleOnRestart({ savedSchedule: savedLongBreakClosedAt(closedAt), focusLogLines, settings, startTime })
      expect(decision.nextBreak).toEqual(freshCycleAfter(stretchEnd))
    })

    // An idle stretch starts at the last input, 20 seconds before its idle line.
    it.each([
      ['idle', 'idle_start', 'idle_end', 6 * oneMinute + 20 * 1000],
      ['lock', 'lock', 'unlock', 6 * oneMinute],
      ['suspend', 'suspend', 'resume', 6 * oneMinute]
    ])('returns a found %s stretch for the break log, with its end and full length', (cause, startEvent, endEvent, awayMilliseconds) => {
      const stretchEnd = startTime - 5 * oneMinute
      const focusLogLines = [focusLine(stretchEnd - 6 * oneMinute, startEvent), focusLine(stretchEnd, endEvent)]
      const decision = scheduleOnRestart({ savedSchedule: savedLongBreakClosedAt(closedAt), focusLogLines, settings, startTime })
      expect(decision.awayBreak).toEqual({ endedAt: stretchEnd, awayMilliseconds, cause })
    })

    it('names the cause that began a stretch other causes joined', () => {
      const focusLogLines = [
        focusLine(closedAt + oneMinute, 'lock'),
        focusLine(closedAt + 2 * oneMinute, 'suspend'),
        focusLine(closedAt + 10 * oneMinute, 'resume'),
        focusLine(closedAt + 11 * oneMinute, 'unlock')
      ]
      const decision = scheduleOnRestart({ savedSchedule: savedLongBreakClosedAt(closedAt), focusLogLines, settings, startTime })
      expect(decision.awayBreak.cause).toBe('lock')
    })

    it('keeps the saved schedule after a stretch under the natural-break time', () => {
      const stretchEnd = startTime - 5 * oneMinute
      const focusLogLines = [focusLine(stretchEnd - 5 * oneMinute + 1, 'lock'), focusLine(stretchEnd, 'unlock')]
      const savedSchedule = savedLongBreakClosedAt(closedAt)
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines, settings, startTime })
      expect(decision.nextBreak).toEqual({ ...savedSchedule.nextBreak, dueAt: startTime + 40 * oneMinute })
    })

    it('measures a stretch that began before Stretchly closed in full', () => {
      const stretchEnd = closedAt + 2 * oneMinute
      const focusLogLines = [focusLine(closedAt - 3 * oneMinute, 'lock'), focusLine(stretchEnd, 'unlock')]
      const decision = scheduleOnRestart({ savedSchedule: savedLongBreakClosedAt(closedAt), focusLogLines, settings, startTime })
      expect(decision.nextBreak.cyclePlace).toEqual(cyclePlace())
      expect(decision.awayBreak).toEqual({ endedAt: stretchEnd, awayMilliseconds: 5 * oneMinute, cause: 'lock' })
    })

    it('starts over from the last of several stretches', () => {
      const lastStretchEnd = startTime - 3 * oneMinute
      const focusLogLines = [
        focusLine(closedAt + oneMinute, 'lock'),
        focusLine(closedAt + 20 * oneMinute, 'unlock'),
        focusLine(lastStretchEnd - 6 * oneMinute, 'suspend'),
        focusLine(lastStretchEnd, 'resume')
      ]
      const decision = scheduleOnRestart({ savedSchedule: savedLongBreakClosedAt(closedAt), focusLogLines, settings, startTime })
      expect(decision.nextBreak).toEqual(freshCycleAfter(lastStretchEnd))
    })

    it('counts a stretch still running at the start up to the start', () => {
      const focusLogLines = [focusLine(startTime - 5 * oneMinute, 'lock')]
      const decision = scheduleOnRestart({ savedSchedule: savedLongBreakClosedAt(closedAt), focusLogLines, settings, startTime })
      expect(decision.nextBreak).toEqual(freshCycleAfter(startTime))
    })

    it('brings the fresh cycle\'s first break one postpone time after the start when it came due while closed', () => {
      const focusLogLines = [focusLine(closedAt, 'lock'), focusLine(closedAt + 10 * oneMinute, 'unlock')]
      const decision = scheduleOnRestart({ savedSchedule: savedLongBreakClosedAt(closedAt), focusLogLines, settings, startTime })
      expect(decision.nextBreak).toEqual({ ...freshCycleAfter(closedAt), dueAt: startTime + 2 * oneMinute })
    })

    it('keeps the saved schedule after a stretch that ended before Stretchly closed', () => {
      const focusLogLines = [
        focusLine(closedAt - 20 * oneMinute, 'lock'),
        focusLine(closedAt - 10 * oneMinute, 'unlock'),
        focusLine(closedAt + oneMinute, 'focus')
      ]
      const savedSchedule = savedLongBreakClosedAt(closedAt)
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines, settings, startTime })
      expect(decision).toEqual({ nextBreak: { ...savedSchedule.nextBreak, dueAt: startTime + 40 * oneMinute }, pause: null, awayBreak: null, closedTimeCountedAsBreak: false })
    })

    it('starts over with a Long break a whole cycle later when Mini breaks are off', () => {
      const longBreaksOnly = { get: (key) => key === 'microbreak' ? false : defaultSettings[key] }
      const stretchEnd = startTime - 5 * oneMinute
      const focusLogLines = [focusLine(stretchEnd - 10 * oneMinute, 'lock'), focusLine(stretchEnd, 'unlock')]
      const decision = scheduleOnRestart({ savedSchedule: savedLongBreakClosedAt(closedAt), focusLogLines, settings: longBreaksOnly, startTime })
      expect(decision.nextBreak).toMatchObject({ dueAt: stretchEnd + 30 * oneMinute, breakType: 'long', cyclePlace: { postponesNumber: 0, postponesOfCurrentBreak: 0 } })
    })

    it('falls back to the closed-time rule when no focus-log line falls in the closed time', () => {
      const focusLogLines = [focusLine(closedAt - 30 * oneMinute, 'lock'), focusLine(closedAt - 20 * oneMinute, 'unlock')]
      const decision = scheduleOnRestart({ savedSchedule: savedLongBreakClosedAt(closedAt), focusLogLines, settings, startTime })
      expect(decision.nextBreak).toBe(null)
    })
  })
})
