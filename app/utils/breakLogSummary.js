import { existsSync, readFileSync } from 'node:fs'
import { breakLogBreakTypes, breakLogEvents } from './breakLog.js'
import { lineTime, parsedLogLine } from './logLines.js'
import { todaysFocusWarning } from './focusLogSummary.js'

// The lines on which stretchly restarts its schedule after the user rested. A lock
// or suspend writes away_break only when it lasted long enough to count.
const realBreakEvents = new Set([
  breakLogEvents.taken, breakLogEvents.naturalBreakRestarted, breakLogEvents.awayBreak
])

// A skipped line could hide a real break, so it is reported rather than passed over.
function parsedLines (logFilePath) {
  if (!existsSync(logFilePath)) return []
  return readFileSync(logFilePath, 'utf8').split('\n').flatMap((text, index) => {
    if (text === '') return []
    const line = parsedLogLine(text, `break log line ${index + 1} of ${logFilePath}`)
    return line === null ? [] : [line]
  })
}

// A line stamped later than now (a clock set back) counts as just now.
function elapsedSince (since, sinceStart) {
  return { since, minutes: Math.max(0, Math.floor((Date.now() - since) / 60000)), sinceStart }
}

function countText (count, singularNoun) {
  return count === 1 ? `1 ${singularNoun}` : `${count} ${singularNoun}s`
}

function isRealBreak (line) {
  return realBreakEvents.has(line.event) &&
    !(line.event === breakLogEvents.taken && line.break_type === breakLogBreakTypes.mini)
}

// When the user last rested, counting from this run's start when no real break has ended
// since. Returns { since, minutes, sinceStart }, since in epoch milliseconds, or null when
// the log holds no start line.
function timeSinceLastBreak (lines) {
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]
    if (isRealBreak(line)) return elapsedSince(lineTime(line), false)
    if (line.event === breakLogEvents.start) return elapsedSince(lineTime(line), true)
  }
  return null
}

// What the headline counts from: the last real break since work started today, else when
// work started, so a restart of stretchly never resets it. workStartedAt is epoch
// milliseconds or null; without it, or with one later than now, which cannot be when work
// started, this falls back to the last break or this run's start.
function timeSinceWorkOrBreak (lines, workStartedAt) {
  if (workStartedAt === null || workStartedAt > Date.now()) return timeSinceLastBreak(lines)
  const lastBreak = lines.findLast(line => isRealBreak(line) && lineTime(line) >= workStartedAt)
  return lastBreak ? elapsedSince(lineTime(lastBreak), false) : elapsedSince(workStartedAt, true)
}

function sinceLastBreakText ({ minutes, sinceStart }) {
  return `${countText(minutes, 'minute')} ${sinceStart ? 'since you started' : 'since your last break'}`
}

function startOfToday () {
  const midnight = new Date(Date.now())
  midnight.setHours(0, 0, 0, 0)
  return midnight.getTime()
}

// The day line's three lines: since when today counts, how long it has run with and without
// breaks, from the task-hours day result, and the break counts. Without a Start, typed or the
// log's first input, since and soFar are null.
function dayLineParts (taskHoursDay, breakCounts) {
  if (taskHoursDay === null || taskHoursDay.daySoFar === null) return { since: null, soFar: null, breakCounts }
  const start = taskHoursDay.start ?? `${taskHoursDay.estimated.start} (first input)`
  const { spanDuration, withoutBreaksDuration } = taskHoursDay.daySoFar
  return {
    since: `Today since ${start}`,
    soFar: `${spanDuration} so far · ${withoutBreaksDuration} without breaks >= 30min`,
    breakCounts
  }
}

// The counts read every line since local midnight, so a restart of stretchly keeps them.
// focusLogPath defaults to the focus-log extension's own log. taskHoursDay is the task-hours
// day result for today, or null when it could not be read. dayLines is { since, soFar,
// breakCounts }. warning is null unless the focus log is missing or stale.
export function longBreakWindowText ({ logFilePath, focusLogPath, workStartedAt = null, taskHoursDay = null }) {
  const lines = parsedLines(logFilePath)
  const sinceWorkOrBreak = timeSinceWorkOrBreak(lines, workStartedAt)
  const midnight = startOfToday()
  const todaysLines = lines.filter(line => lineTime(line) >= midnight)
  const breaksTaken = todaysLines.filter(isRealBreak).length
  const postponed = todaysLines.filter(line => line.event === breakLogEvents.postponed).length
  const breakCounts = `${countText(breaksTaken, 'break')} taken · ${postponed} postponed`
  const headline = sinceWorkOrBreak === null ? '' : sinceLastBreakText(sinceWorkOrBreak)
  // Staleness counts from the headline's point too: a restart starts no new stretch of
  // work, and the focus log writes nothing at a restart unless the focus changes.
  const warning = todaysFocusWarning({
    focusLogPath, midnight, lastBreakEnded: sinceWorkOrBreak === null ? null : sinceWorkOrBreak.since
  })
  return { headline, dayLines: dayLineParts(taskHoursDay, breakCounts), warning }
}

// secondsText is stretchly's own lead-time text, kept when the lead time is not whole minutes.
export function longBreakWarning ({ leadMilliseconds, secondsText, logFilePath, workStartedAt = null }) {
  const firstSentence = leadMilliseconds > 0 && leadMilliseconds % 60000 === 0
    ? `Long break in ${countText(leadMilliseconds / 60000, 'minute')}.`
    : `${secondsText}.`
  const sinceWorkOrBreak = timeSinceWorkOrBreak(parsedLines(logFilePath), workStartedAt)
  if (sinceWorkOrBreak === null) return firstSentence
  return `${firstSentence} ${sinceLastBreakText(sinceWorkOrBreak)}.`
}
