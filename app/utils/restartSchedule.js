import { firstBreakOfFreshCycle, settingsPrefixAtCyclePosition, settingsPrefixOfBreakType } from './breakTypes.js'
import { awaySpells } from './focusLogSummary.js'
import { lineTime } from './logLines.js'

// When the saved schedule was last written, so when Stretchly closed, as epoch milliseconds;
// NaN when it holds no time.
export function closedAt (savedSchedule) {
  return Date.parse(savedSchedule?.writtenAt)
}

// No break planned and no pause, so the planner starts a full interval from the start.
function fullInterval ({ closedTimeCountedAsBreak = false } = {}) {
  return { nextBreak: null, pause: null, awayBreak: null, closedTimeCountedAsBreak }
}

// Takes no clock and no file, so every restart case can be tested from plain values. Both
// nextBreak and pause null mean a full interval; awayBreak is a break found in the focus log.
export function scheduleOnRestart ({ savedSchedule, focusLogLines, settings, startTime }) {
  const closedAtMilliseconds = closedAt(savedSchedule)
  if (Number.isNaN(closedAtMilliseconds)) return fullInterval()
  const savedPause = usablePause(savedSchedule.pause, settings)
  const savedNextBreak = usableNextBreak(savedSchedule.nextBreak, settings)
  // Idle, Do Not Disturb or an app exclusion clearing the schedule saves no break, yet a
  // break taken while closed must still be found.
  const scheduleWasCleared = savedSchedule.nextBreak === null && (savedSchedule.pause ?? null) === null
  if (savedPause === null && savedNextBreak === null && !scheduleWasCleared) return fullInterval()
  const closedMilliseconds = startTime - closedAtMilliseconds
  const naturalBreakMilliseconds = settings.get('naturalBreaksInactivityResetTime')
  const focusLogCanAnswer = focusLogLines.some(line =>
    lineTime(line) >= closedAtMilliseconds && lineTime(line) < startTime)
  let awayBreak = null
  if (focusLogCanAnswer) {
    const lastAwayStretch = awaySpells(focusLogLines, startTime)
      .filter(spell => spell.until > closedAtMilliseconds && spell.until - spell.from >= naturalBreakMilliseconds)
      .at(-1)
    if (lastAwayStretch) {
      awayBreak = { endedAt: lastAwayStretch.until, awayMilliseconds: lastAwayStretch.until - lastAwayStretch.from, cause: lastAwayStretch.cause }
    }
  }
  // With no line in the closed time the log cannot say whether the user was away, so a
  // closure as long as a natural break counts as one, ending at the start.
  const closedTimeCountsAsBreak = !focusLogCanAnswer && closedMilliseconds >= naturalBreakMilliseconds
  if (savedPause !== null && savedPause.endsAt > startTime) {
    // A break during a pause leaves breaks to start over when the pause ends.
    const breakTakenDuringPause = awayBreak !== null || closedTimeCountsAsBreak
    const pause = breakTakenDuringPause ? { ...savedPause, resumesFrom: null } : savedPause
    return { nextBreak: null, pause, awayBreak, closedTimeCountedAsBreak: closedTimeCountsAsBreak }
  }
  if (closedTimeCountsAsBreak) return fullInterval({ closedTimeCountedAsBreak: true })
  let nextBreak = savedNextBreak
  if (savedPause !== null) {
    nextBreak = breakAfterPauseEnded(savedPause, awayBreak, settings)
  } else if (awayBreak !== null) {
    nextBreak = freshCycleAfter(settings, awayBreak.endedAt)
  }
  return {
    nextBreak: nextBreak && { ...nextBreak, dueAt: dueAtAfterRestart(nextBreak, settings, startTime) },
    pause: null,
    awayBreak,
    closedTimeCountedAsBreak: false
  }
}

// A pause that ended while closed picks up where it left off from the time it ended. After
// a break taken during it, breaks start over from its end, or from the end of a break found
// after it.
function breakAfterPauseEnded ({ endsAt, resumesFrom }, awayBreak, settings) {
  if (resumesFrom === null || awayBreak !== null) {
    return freshCycleAfter(settings, Math.max(endsAt, awayBreak?.endedAt ?? endsAt))
  }
  const { millisecondsLeft, ...plannedBreak } = resumesFrom
  return { ...plannedBreak, dueAt: endsAt + millisecondsLeft }
}

// The first break of a fresh cycle after a break ending at breakEnd, no postpones used; null
// when both kinds are switched off.
function freshCycleAfter (settings, breakEnd) {
  const firstBreak = firstBreakOfFreshCycle(settings)
  if (firstBreak === null) return null
  const { breakType, breakNumber, interval } = firstBreak
  return {
    dueAt: breakEnd + interval,
    breakType,
    cyclePlace: { breakNumber, postponesNumber: 0, postponesOfCurrentBreak: 0 },
    keptBreak: null
  }
}

// A break that came due while closed waits one postpone time of its kind, so a start never
// opens with a break; that wait counts as no postpone.
function dueAtAfterRestart (nextBreak, settings, startTime) {
  if (nextBreak.dueAt > startTime) return nextBreak.dueAt
  return startTime + settings.get(`${settingsPrefixOfBreakType[nextBreak.breakType]}PostponeTime`)
}

// The saved pause with its end as milliseconds, or null when the file holds none. A resume
// point it cannot plan leaves breaks to start over when the pause ends.
function usablePause (savedPause, settings) {
  if (!savedPause || typeof savedPause !== 'object') return null
  const endsAt = Date.parse(savedPause.endsAt)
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
