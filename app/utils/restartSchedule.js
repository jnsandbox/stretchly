import { settingsPrefixAtCyclePosition, settingsPrefixOfBreakType } from './breakTypes.js'

// Takes no clock and no file, so every restart case can be tested from plain values.
// A nextBreak of null means a full interval from the start.
export function scheduleOnRestart ({ savedSchedule, focusLogLines, settings, startTime }) {
  const writtenAtMilliseconds = Date.parse(savedSchedule?.writtenAt)
  const savedNextBreak = usableNextBreak(savedSchedule, settings)
  if (Number.isNaN(writtenAtMilliseconds) || savedNextBreak === null) return { nextBreak: null }
  const closedMilliseconds = startTime - writtenAtMilliseconds
  // focusLogLines holds only lines from the closed time; with none the log cannot say
  // whether the user was away, so a closure as long as a natural break counts as one.
  const focusLogCanAnswer = focusLogLines.length > 0
  if (!focusLogCanAnswer && closedMilliseconds >= settings.get('naturalBreaksInactivityResetTime')) {
    return { nextBreak: null }
  }
  return { nextBreak: { ...savedNextBreak, dueAt: dueAtAfterRestart(savedNextBreak, settings, startTime) } }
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
