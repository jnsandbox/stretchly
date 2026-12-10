const settingsPrefixOfBreakType = { mini: 'microbreak', long: 'break' }

// Decides the schedule Stretchly starts with from the one saved before it closed.
// The caller reads the saved schedule and the focus log and passes the start time, so
// this holds no clock and no file. A nextBreak of null means a full interval from the start.
export function scheduleOnRestart ({ savedSchedule, focusLogLines, settings, startTime }) {
  const writtenAt = Date.parse(savedSchedule?.writtenAt)
  const savedNextBreak = usableNextBreak(savedSchedule, settings)
  if (Number.isNaN(writtenAt) || savedNextBreak === null) return { nextBreak: null }
  const closedMilliseconds = startTime - writtenAt
  // focusLogLines holds only lines from the closed time; with none the log cannot say
  // whether the user was away, so a closure as long as a natural break counts as one.
  const focusLogCanAnswer = focusLogLines.length > 0
  if (!focusLogCanAnswer && closedMilliseconds >= settings.get('naturalBreaksInactivityResetTime')) {
    return { nextBreak: null }
  }
  return { nextBreak: withOverdueRule(savedNextBreak, settings, startTime) }
}

// A break that came due while closed waits one postpone time of its kind, so a start never
// opens with a break; that wait counts as no postpone.
function withOverdueRule (nextBreak, settings, startTime) {
  if (nextBreak.dueAt > startTime) return nextBreak
  const settingsPrefix = settingsPrefixOfBreakType[nextBreak.breakType]
  return { ...nextBreak, dueAt: startTime + settings.get(`${settingsPrefix}PostponeTime`) }
}

// The saved next break with its due time as milliseconds, or null when the file holds none
// Stretchly can plan: garbled, or of a kind switched off since.
function usableNextBreak (savedSchedule, settings) {
  const nextBreak = savedSchedule?.nextBreak
  if (!nextBreak || typeof nextBreak !== 'object') return null
  const dueAt = Date.parse(nextBreak.dueAt)
  const settingsPrefix = settingsPrefixOfBreakType[nextBreak.breakType]
  const countsAreUsable = ['breakNumber', 'postponesNumber', 'postponesOfCurrentBreak']
    .every(countName => Number.isInteger(nextBreak[countName]) && nextBreak[countName] >= 0)
  if (Number.isNaN(dueAt) || !settingsPrefix || !settings.get(settingsPrefix) || !countsAreUsable) return null
  return {
    dueAt,
    breakType: nextBreak.breakType,
    breakNumber: nextBreak.breakNumber,
    postponesNumber: nextBreak.postponesNumber,
    postponesOfCurrentBreak: nextBreak.postponesOfCurrentBreak
  }
}
