import { settingsPrefixAtCyclePosition, settingsPrefixOfBreakType } from './breakTypes.js'
import { awaySpells } from './focusLogSummary.js'
import { lineTime } from './logLines.js'

// Takes no clock and no file, so every restart case can be tested from plain values.
// A nextBreak of null means a full interval from the start. awayBreak is the break found in
// the focus log, { endedAt, awayMilliseconds, cause }, for the break log, or null.
export function scheduleOnRestart ({ savedSchedule, focusLogLines, settings, startTime }) {
  const writtenAtMilliseconds = Date.parse(savedSchedule?.writtenAt)
  const savedNextBreak = usableNextBreak(savedSchedule, settings)
  if (Number.isNaN(writtenAtMilliseconds) || savedNextBreak === null) return { nextBreak: null, awayBreak: null }
  const closedMilliseconds = startTime - writtenAtMilliseconds
  const naturalBreakMilliseconds = settings.get('naturalBreaksInactivityResetTime')
  const focusLogCanAnswer = focusLogLines.some(line =>
    lineTime(line) >= writtenAtMilliseconds && lineTime(line) < startTime)
  if (focusLogCanAnswer) {
    const lastBreakAway = awaySpells(focusLogLines, startTime)
      .filter(spell => spell.until > writtenAtMilliseconds && spell.until - spell.from >= naturalBreakMilliseconds)
      .at(-1)
    if (lastBreakAway) {
      const nextBreak = firstBreakOfFreshCycle(settings, lastBreakAway.until)
      return {
        nextBreak: { ...nextBreak, dueAt: dueAtAfterRestart(nextBreak, settings, startTime) },
        awayBreak: { endedAt: lastBreakAway.until, awayMilliseconds: lastBreakAway.until - lastBreakAway.from, cause: lastBreakAway.cause }
      }
    }
  } else if (closedMilliseconds >= naturalBreakMilliseconds) {
    // With no line in the closed time the log cannot say whether the user was away, so a
    // closure as long as a natural break counts as one.
    return { nextBreak: null, awayBreak: null }
  }
  return { nextBreak: { ...savedNextBreak, dueAt: dueAtAfterRestart(savedNextBreak, settings, startTime) }, awayBreak: null }
}

// The break the planner would plan first after a break ending at breakEnd: the first place in
// the mini/Long cycle, no postpones used, one interval of that place after breakEnd.
function firstBreakOfFreshCycle (settings, breakEnd) {
  const breakNumber = 1
  const breakType = settingsPrefixAtCyclePosition(settings, breakNumber) === 'microbreak' ? 'mini' : 'long'
  const miniBreakInterval = settings.get('microbreakInterval')
  // With Mini breaks off a Long break takes the place of a whole cycle of Mini breaks.
  const interval = settings.get('microbreak') ? miniBreakInterval : miniBreakInterval * (settings.get('breakInterval') + 1)
  return { dueAt: breakEnd + interval, breakType, breakNumber, postponesNumber: 0, postponesOfCurrentBreak: 0 }
}

// A break that came due while closed waits one postpone time of its kind, so a start never
// opens with a break; that wait counts as no postpone.
function dueAtAfterRestart (nextBreak, settings, startTime) {
  if (nextBreak.dueAt > startTime) return nextBreak.dueAt
  return startTime + settings.get(`${settingsPrefixOfBreakType[nextBreak.breakType]}PostponeTime`)
}

// The saved next break with its due time as milliseconds, or null when the file holds none
// Stretchly can plan: garbled, or of a kind its cycle position no longer gives, since the
// planner works the kind out again from that position after a warning or a postpone.
function usableNextBreak (savedSchedule, settings) {
  const nextBreak = savedSchedule?.nextBreak
  if (!nextBreak || typeof nextBreak !== 'object') return null
  const dueAt = Date.parse(nextBreak.dueAt)
  const countsAreUsable = ['breakNumber', 'postponesNumber', 'postponesOfCurrentBreak']
    .every(countName => Number.isInteger(nextBreak[countName]) && nextBreak[countName] >= 0)
  if (Number.isNaN(dueAt) || !countsAreUsable) return null
  const settingsPrefix = settingsPrefixOfBreakType[nextBreak.breakType]
  if (!settingsPrefix || settingsPrefix !== settingsPrefixAtCyclePosition(settings, nextBreak.breakNumber)) return null
  return {
    dueAt,
    breakType: nextBreak.breakType,
    breakNumber: nextBreak.breakNumber,
    postponesNumber: nextBreak.postponesNumber,
    postponesOfCurrentBreak: nextBreak.postponesOfCurrentBreak
  }
}
