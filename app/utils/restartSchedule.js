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

// The saved next break with its due times as milliseconds, or null when the file holds none
// Stretchly can plan.
function usableNextBreak (savedSchedule, settings) {
  const nextBreak = usableBreak(savedSchedule?.nextBreak, settings)
  if (nextBreak === null) return null
  const savedKeptBreak = savedSchedule.nextBreak.keptBreak ?? null
  const keptBreak = savedKeptBreak === null ? null : usableBreak(savedKeptBreak, settings)
  if (savedKeptBreak !== null && keptBreak === null) return null
  return { ...nextBreak, keptBreak }
}

// A saved break with its due time as milliseconds, or null when it is garbled or of a kind
// its cycle position no longer gives, since the planner works the kind out again from that
// position after a warning or a postpone.
function usableBreak (savedBreak, settings) {
  if (!savedBreak || typeof savedBreak !== 'object') return null
  const dueAt = Date.parse(savedBreak.dueAt)
  const cyclePlace = usableCyclePlace(savedBreak.cyclePlace)
  if (Number.isNaN(dueAt) || cyclePlace === null) return null
  const settingsPrefix = settingsPrefixOfBreakType[savedBreak.breakType]
  if (!settingsPrefix || settingsPrefix !== settingsPrefixAtCyclePosition(settings, cyclePlace.breakNumber)) return null
  return { dueAt, breakType: savedBreak.breakType, cyclePlace }
}

function usableCyclePlace (savedCyclePlace) {
  if (!savedCyclePlace || typeof savedCyclePlace !== 'object') return null
  const countNames = ['breakNumber', 'postponesNumber', 'postponesOfCurrentBreak']
  const countsAreUsable = countNames.every(countName => Number.isInteger(savedCyclePlace[countName]) && savedCyclePlace[countName] >= 0)
  if (!countsAreUsable) return null
  return Object.fromEntries(countNames.map(countName => [countName, savedCyclePlace[countName]]))
}
