import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { lineTime, padded } from './logLines.js'

// The event names and break types the break-log summary reads.
export const breakLogEvents = {
  start: 'start',
  taken: 'taken',
  postponed: 'postponed',
  naturalBreakRestarted: 'natural_break_restarted',
  awayBreak: 'away_break'
}
export const breakLogBreakTypes = { mini: 'mini' }

// Local time as 2026-10-13T15:12:03.042+02:00, the format of the GNOME extension's
// ~/.local/state/break-timer/focus.jsonl, so the two logs join on time.
function localTimestamp (date) {
  const offsetMinutes = -date.getTimezoneOffset()
  const offsetSign = offsetMinutes < 0 ? '-' : '+'
  const absoluteOffsetMinutes = Math.abs(offsetMinutes)
  return `${date.getFullYear()}-${padded(date.getMonth() + 1)}-${padded(date.getDate())}` +
    `T${padded(date.getHours())}:${padded(date.getMinutes())}:${padded(date.getSeconds())}` +
    `.${padded(date.getMilliseconds(), 3)}` +
    `${offsetSign}${padded(Math.floor(absoluteOffsetMinutes / 60))}:${padded(absoluteOffsetMinutes % 60)}`
}

function minutesToOneDecimal (milliseconds) {
  return Math.round(milliseconds / 6000) / 10
}

function secondsToOneDecimal (milliseconds) {
  return Math.round(milliseconds / 100) / 10
}

// With no earlier line there was no earlier run to end badly. A break found in the focus
// log at this start is written before the start line, so the previous run ended before it.
function previousRunEndedCleanly (previousContents) {
  if (previousContents.trimEnd() === '') return true
  const previousLines = previousContents.trimEnd().split('\n')
  for (let index = previousLines.length - 1; index >= 0; index--) {
    try {
      const line = JSON.parse(previousLines[index])
      if (!line.found_on_restart) return line.event === 'quit'
    } catch {
      return false
    }
  }
  return true
}

// A timed pause that ended while Stretchly was closed wrote no resumed line, so a later
// pause continues it only when written before it ran out.
function pauseStillRan (pausedLine, laterPausedLine) {
  return pausedLine.pause_minutes === null || lineTime(pausedLine) + pausedLine.pause_minutes * 60000 >= lineTime(laterPausedLine)
}

// record… methods append a line; note… methods only update what later lines report.
export default class BreakLog {
  constructor (logFilePath) {
    this.logFilePath = logFilePath
    this.shownBreak = null
    this.pausedAt = null
  }

  // breakType is 'mini' or 'long'. Break events and a quit read the popup shown last.
  // startedEarly marks a break a skip ahead brought on, as opposed to the schedule; it
  // writes a line, so a skip whose break never starts leaves none. shownAgain marks one shown
  // again after a pause or a restart, whose first showing wrote that line.
  noteBreakShown ({ breakType, startedEarly = false, shownAgain = false }) {
    this.shownBreak = { breakType, shownAt: Date.now(), startedEarly }
    if (startedEarly && !shownAgain) {
      this._append({ event: 'started_early', break_type: breakType })
    }
  }

  // Called on every close, whether or not the close wrote a line, so a later quit
  // does not report a popup that is gone.
  noteBreakClosed () {
    this.shownBreak = null
  }

  recordTaken () {
    this._appendBreakEvent({ event: breakLogEvents.taken })
  }

  recordFinishedEarly () {
    this._appendBreakEvent({ event: 'finished_early' })
  }

  // previousPostpones counts this break's postpones before this one.
  recordPostponed ({ previousPostpones }) {
    this._appendBreakEvent({ event: breakLogEvents.postponed, previous_postpones: previousPostpones })
  }

  // Only a skip that ends a showing popup is a way out of a break; the break it brings
  // on is written when that break shows.
  recordSkippedAhead () {
    if (this.shownBreak) {
      this._appendBreakEvent({ event: 'skipped_ahead' })
    }
  }

  recordStart () {
    const previousContents = existsSync(this.logFilePath) ? readFileSync(this.logFilePath, 'utf8') : ''
    // A run killed mid-write leaves a line without its newline; end it so the start line stays whole.
    if (previousContents !== '' && !previousContents.endsWith('\n')) {
      appendFileSync(this.logFilePath, '\n')
    }
    this._append({ event: breakLogEvents.start, previous_run_ended_cleanly: previousRunEndedCleanly(previousContents) })
  }

  // millisecondsToNextBreak is null while paused or during a break.
  recordQuit ({ millisecondsToNextBreak }) {
    const fields = {
      event: 'quit',
      minutes_to_next_break: millisecondsToNextBreak === null
        ? null
        : minutesToOneDecimal(millisecondsToNextBreak)
    }
    if (this.shownBreak) {
      this._appendBreakEvent(fields)
    } else {
      this._append(fields)
    }
  }

  // pauseMilliseconds is stretchly's own pause length, where 1 means indefinite.
  recordPaused ({ scheduledBreakType, pauseMilliseconds }) {
    // A pause while paused only changes the length; breaks stopped at the first.
    this.pausedAt ??= Date.now()
    this._appendScheduleEvent({
      event: 'paused',
      pause_minutes: pauseMilliseconds === 1 ? null : minutesToOneDecimal(pauseMilliseconds)
    }, scheduledBreakType)
  }

  // A pause carried across a restart is measured from the paused line that stopped breaks,
  // or from now when the log holds no open pause.
  noteCarriedPause () {
    const contents = existsSync(this.logFilePath) ? readFileSync(this.logFilePath, 'utf8') : ''
    const pauseLines = contents.split('\n')
      .map(text => { try { return JSON.parse(text) } catch { return null } })
      .filter(line => line?.event === 'paused' || line?.event === 'resumed')
    let firstOpenPauseIndex = pauseLines.length
    while (firstOpenPauseIndex > 0 && pauseLines[firstOpenPauseIndex - 1].event === 'paused' &&
      (firstOpenPauseIndex === pauseLines.length || pauseStillRan(pauseLines[firstOpenPauseIndex - 1], pauseLines[firstOpenPauseIndex]))) {
      firstOpenPauseIndex--
    }
    const firstOpenPause = pauseLines[firstOpenPauseIndex]
    this.pausedAt = firstOpenPause ? lineTime(firstOpenPause) : Date.now()
  }

  // Writes nothing unless a logged pause is open.
  recordResumed () {
    if (this.pausedAt === null) return
    this._append({ event: 'resumed', paused_minutes: minutesToOneDecimal(Date.now() - this.pausedAt) })
    this.pausedAt = null
  }

  // cause is 'lock' or 'suspend', whichever started the time away.
  recordAwayBreak ({ awayMilliseconds, cause, scheduledBreakType }) {
    this._appendScheduleEvent({
      event: breakLogEvents.awayBreak, away_seconds: Math.round(awayMilliseconds / 1000), cause
    }, scheduledBreakType)
  }

  // A break taken while Stretchly was closed, found in the focus log at start. Stamped at its
  // end, which is before the start line it is written ahead of, so the log stays in time order.
  recordFoundAwayBreak ({ endedAt, awayMilliseconds, cause }) {
    this._append({
      event: breakLogEvents.awayBreak, away_seconds: Math.round(awayMilliseconds / 1000), cause, found_on_restart: true
    }, new Date(endedAt))
  }

  // stretchly never clears for idle while a popup shows, so there is no shown break to report.
  recordNaturalBreakCleared ({ scheduledBreakType }) {
    this._append({ event: 'natural_break_cleared', break_type: scheduledBreakType })
  }

  recordNaturalBreakRestarted ({ idleMilliseconds }) {
    this._append({ event: breakLogEvents.naturalBreakRestarted, idle_seconds: Math.round(idleMilliseconds / 1000) })
  }

  // stretchly never clears for Do Not Disturb while a popup shows, so there is no shown break to report.
  recordDoNotDisturbCleared ({ scheduledBreakType }) {
    this._append({ event: 'do_not_disturb_cleared', break_type: scheduledBreakType })
  }

  recordDoNotDisturbRestarted () {
    this._append({ event: 'do_not_disturb_restarted' })
  }

  // A popup showing is the break acted on; otherwise it is the break scheduled next.
  _appendScheduleEvent (fields, scheduledBreakType) {
    if (this.shownBreak) {
      this._appendBreakEvent(fields)
    } else {
      this._append({ ...fields, break_type: scheduledBreakType })
    }
  }

  // Nulls mark a call stretchly made with no popup on record; the event itself still counts.
  _appendBreakEvent (fields) {
    this._append({
      ...fields,
      break_type: this.shownBreak?.breakType ?? null,
      seconds_shown: this.shownBreak ? secondsToOneDecimal(Date.now() - this.shownBreak.shownAt) : null,
      ...(this.shownBreak?.startedEarly && { started_early: true })
    })
  }

  _append (fields, time = new Date()) {
    appendFileSync(this.logFilePath, JSON.stringify({ time: localTimestamp(time), ...fields }) + '\n')
  }
}
