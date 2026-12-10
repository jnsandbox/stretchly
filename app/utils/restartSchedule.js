import { settingsPrefixAtCyclePosition, settingsPrefixOfBreakType } from './breakTypes.js'

const fullInterval = { nextBreak: null, pause: null }

// Takes no clock and no file, so every restart case can be tested from plain values.
// A nextBreak and pause both null mean a full interval from the start.
export function scheduleOnRestart ({ savedSchedule, focusLogLines, settings, startTime }) {
  const writtenAtMilliseconds = Date.parse(savedSchedule?.writtenAt)
  if (Number.isNaN(writtenAtMilliseconds)) return fullInterval
  const closedMilliseconds = startTime - writtenAtMilliseconds
  // focusLogLines holds only lines from the closed time; with none the log cannot say
  // whether the user was away, so a closure as long as a natural break counts as one.
  const focusLogCanAnswer = focusLogLines.length > 0
  const closedTimeCountsAsBreak = !focusLogCanAnswer && closedMilliseconds >= settings.get('naturalBreaksInactivityResetTime')
  const savedPause = usablePause(savedSchedule.pause, settings)
  if (savedPause !== null && (savedPause.endsAt === null || savedPause.endsAt > startTime)) {
    // A break during a pause leaves breaks to start over when the pause ends.
    return { nextBreak: null, pause: closedTimeCountsAsBreak ? { ...savedPause, resumesFrom: null } : savedPause }
  }
  if (closedTimeCountsAsBreak) return fullInterval
  const savedNextBreak = savedPause === null ? usableNextBreak(savedSchedule.nextBreak, settings) : breakResumedAtEndOf(savedPause)
  if (savedNextBreak === null) return fullInterval
  return { nextBreak: { ...savedNextBreak, dueAt: dueAtAfterRestart(savedNextBreak, settings, startTime) }, pause: null }
}

// A pause that ended while closed picks up where it left off from the time it ended.
function breakResumedAtEndOf ({ endsAt, resumesFrom }) {
  if (resumesFrom === null) return null
  const { millisecondsLeft, ...plannedBreak } = resumesFrom
  return { ...plannedBreak, dueAt: endsAt + millisecondsLeft }
}

// A break that came due while closed waits one postpone time of its kind, so a start never
// opens with a break; that wait counts as no postpone.
function dueAtAfterRestart (nextBreak, settings, startTime) {
  if (nextBreak.dueAt > startTime) return nextBreak.dueAt
  return startTime + settings.get(`${settingsPrefixOfBreakType[nextBreak.breakType]}PostponeTime`)
}

// The saved pause with its end as milliseconds (null for no end), or null when the file
// holds none. A resume point it cannot plan leaves breaks to start over when the pause ends.
function usablePause (savedPause, settings) {
  if (!savedPause || typeof savedPause !== 'object') return null
  const endsAt = savedPause.endsAt === null ? null : Date.parse(savedPause.endsAt)
  if (Number.isNaN(endsAt)) return null
  const resumesFrom = usablePlannedBreak(savedPause.resumesFrom, settings)
  const millisecondsLeft = savedPause.resumesFrom?.millisecondsLeft
  if (resumesFrom === null || !(Number.isFinite(millisecondsLeft) && millisecondsLeft >= 0)) {
    return { endsAt, resumesFrom: null }
  }
  return { endsAt, resumesFrom: { ...resumesFrom, millisecondsLeft } }
}

// The saved next break with its due times as milliseconds, or null when the file holds none
// Stretchly can plan.
function usableNextBreak (savedNextBreak, settings) {
  const plannedBreak = usablePlannedBreak(savedNextBreak, settings)
  const dueAt = Date.parse(savedNextBreak?.dueAt)
  if (plannedBreak === null || Number.isNaN(dueAt)) return null
  return { ...plannedBreak, dueAt }
}

// A saved break's kind, cycle place and the break it stepped in front of, if started early;
// null when any of them is unusable.
function usablePlannedBreak (savedBreak, settings) {
  const kindAndPlace = usableKindAndPlace(savedBreak, settings)
  if (kindAndPlace === null) return null
  const savedKeptBreak = savedBreak.keptBreak ?? null
  if (savedKeptBreak === null) return { ...kindAndPlace, keptBreak: null }
  const keptBreak = usableKindAndPlace(savedKeptBreak, settings)
  const keptDueAt = Date.parse(savedKeptBreak.dueAt)
  if (keptBreak === null || Number.isNaN(keptDueAt)) return null
  return { ...kindAndPlace, keptBreak: { ...keptBreak, dueAt: keptDueAt } }
}

// A saved break's kind and cycle place, or null when garbled or of a kind its cycle position
// no longer gives, since the planner works the kind out again from that position after a
// warning or a postpone.
function usableKindAndPlace (savedBreak, settings) {
  if (!savedBreak || typeof savedBreak !== 'object') return null
  const cyclePlace = usableCyclePlace(savedBreak.cyclePlace)
  if (cyclePlace === null) return null
  const settingsPrefix = settingsPrefixOfBreakType[savedBreak.breakType]
  if (!settingsPrefix || settingsPrefix !== settingsPrefixAtCyclePosition(settings, cyclePlace.breakNumber)) return null
  return { breakType: savedBreak.breakType, cyclePlace }
}

function usableCyclePlace (savedCyclePlace) {
  if (!savedCyclePlace || typeof savedCyclePlace !== 'object') return null
  const countNames = ['breakNumber', 'postponesNumber', 'postponesOfCurrentBreak']
  const countsAreUsable = countNames.every(countName => Number.isInteger(savedCyclePlace[countName]) && savedCyclePlace[countName] >= 0)
  if (!countsAreUsable) return null
  return Object.fromEntries(countNames.map(countName => [countName, savedCyclePlace[countName]]))
}
