import { vi, expect } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import log from 'electron-log/main.js'
import { longBreakWarning, longBreakWindowText } from '../app/utils/breakLogSummary'
import BreakLog from '../app/utils/breakLog'

vi.mock('electron-log/main.js', () => ({ default: { warn: vi.fn() } }))

process.env.TZ = 'Europe/Amsterdam'

const twoMinutes = 120000

let logFolder = null
let logFilePath = null
let focusLogPath = null

// The day line with no Start known: the break counts alone.
function countsAlone (breakCounts) {
  return { since: null, soFar: null, breakCounts }
}

async function writeLog (lines) {
  await writeFile(logFilePath, lines.map(line => JSON.stringify(line)).join('\n') + '\n')
}

beforeEach(async () => {
  logFolder = await mkdtemp(join(tmpdir(), 'stretchly-break-log-summary-'))
  logFilePath = join(logFolder, 'breaks.jsonl')
  focusLogPath = join(logFolder, 'focus.jsonl')
  // No desktop entries, so app names fall back to the app ID.
  process.env.XDG_DATA_HOME = join(logFolder, 'data')
  process.env.XDG_DATA_DIRS = join(logFolder, 'data-dirs')
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-20T10:00:30.000+02:00'))
})

afterEach(async () => {
  vi.useRealTimers()
  vi.clearAllMocks()
  await rm(logFolder, { recursive: true, force: true })
})

describe('long break warning', () => {
  // secondsText stands in for stretchly's own translated lead-time text.
  function warning (leadMilliseconds = twoMinutes) {
    return longBreakWarning({
      leadMilliseconds,
      secondsText: `Long break in ${leadMilliseconds / 1000} seconds`,
      logFilePath
    })
  }

  it('counts from a long break run to its full length', async () => {
    await writeLog([
      { time: '2026-10-20T08:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:07:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 }
    ])
    expect(warning())
      .toBe('Long break in 2 minutes. 53 minutes since your last break.')
  })

  it('counts from the end of a natural break', async () => {
    await writeLog([
      { time: '2026-10-20T08:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:40:00.000+02:00', event: 'natural_break_restarted', idle_seconds: 400 }
    ])
    expect(warning())
      .toBe('Long break in 2 minutes. 20 minutes since your last break.')
  })

  it('counts from the end of a lock or suspend long enough to be a break', async () => {
    await writeLog([
      { time: '2026-10-20T08:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:30:00.000+02:00', event: 'away_break', away_seconds: 600, cause: 'lock', break_type: 'long' }
    ])
    expect(warning())
      .toBe('Long break in 2 minutes. 30 minutes since your last break.')
  })

  it('does not count postpones, pauses, early finishes or mini breaks as breaks', async () => {
    await writeLog([
      { time: '2026-10-20T08:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:00:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 },
      { time: '2026-10-20T09:10:00.000+02:00', event: 'paused', pause_minutes: 30, break_type: 'long' },
      { time: '2026-10-20T09:40:00.000+02:00', event: 'resumed', paused_minutes: 30 },
      { time: '2026-10-20T09:45:00.000+02:00', event: 'taken', break_type: 'mini', seconds_shown: 20 },
      { time: '2026-10-20T09:50:00.000+02:00', event: 'postponed', previous_postpones: 0, break_type: 'long', seconds_shown: 3 },
      { time: '2026-10-20T09:55:00.000+02:00', event: 'finished_early', break_type: 'long', seconds_shown: 10 }
    ])
    expect(warning())
      .toBe('Long break in 2 minutes. 60 minutes since your last break.')
  })

  it('counts from the start when no break has ended since', async () => {
    await writeLog([
      { time: '2026-10-20T08:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T08:30:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 },
      { time: '2026-10-20T09:00:00.000+02:00', event: 'quit', minutes_to_next_break: 25 },
      { time: '2026-10-20T09:07:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:20:00.000+02:00', event: 'away_break', away_seconds: 360, cause: 'suspend', break_type: 'long' },
      { time: '2026-10-20T09:30:00.000+02:00', event: 'start', previous_run_ended_cleanly: false }
    ])
    expect(warning())
      .toBe('Long break in 2 minutes. 30 minutes since you started.')
  })

  it('counts the minutes afresh each time the warning shows', async () => {
    await writeLog([
      { time: '2026-10-20T09:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:58:00.000+02:00', event: 'postponed', previous_postpones: 0, break_type: 'long', seconds_shown: 3 }
    ])
    expect(warning())
      .toBe('Long break in 2 minutes. 60 minutes since you started.')
    vi.setSystemTime(new Date('2026-10-20T10:08:29.000+02:00'))
    expect(warning())
      .toBe('Long break in 2 minutes. 68 minutes since you started.')
  })

  it('keeps only the first sentence when the log has no start of this run', async () => {
    expect(warning()).toBe('Long break in 2 minutes.')
  })

  it('says a whole number of minutes of lead time in minutes', async () => {
    expect(warning(60000)).toBe('Long break in 1 minute.')
  })

  it('keeps stretchly\'s seconds text for a lead time short of whole minutes', async () => {
    expect(warning(30000)).toBe('Long break in 30 seconds.')
    expect(warning(90000)).toBe('Long break in 90 seconds.')
  })

  it('says a single minute since the last break in the singular', async () => {
    await writeLog([
      { time: '2026-10-20T08:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:59:00.000+02:00', event: 'natural_break_restarted', idle_seconds: 400 }
    ])
    expect(warning()).toBe('Long break in 2 minutes. 1 minute since your last break.')
  })

  it('warns in the log about a line it cannot read', async () => {
    await writeFile(logFilePath,
      '{"time":"2026-10-20T08:00:00.000+02:00","event":"start","previous_run_ended_cleanly":true}\n' +
      '{"time":"2026-10-20T09:07:00.000+02:00","event":"tak\n')
    expect(warning()).toBe('Long break in 2 minutes. 120 minutes since you started.')
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('cannot read break log line 2'))
  })
})

describe('long break window text', () => {
  const noFocusLog = 'No window data today. Is the focus-log extension running?'

  it('heads with the time since the last break and counts today\'s breaks across a restart', async () => {
    await writeLog([
      { time: '2026-10-19T17:00:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 },
      { time: '2026-10-19T17:10:00.000+02:00', event: 'postponed', previous_postpones: 0, break_type: 'long', seconds_shown: 3 },
      { time: '2026-10-20T08:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T08:20:00.000+02:00', event: 'natural_break_restarted', idle_seconds: 400 },
      { time: '2026-10-20T08:30:00.000+02:00', event: 'quit', minutes_to_next_break: 25 },
      { time: '2026-10-20T08:40:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:00:00.000+02:00', event: 'away_break', away_seconds: 600, cause: 'lock', break_type: 'long' },
      { time: '2026-10-20T09:08:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 }
    ])
    expect(longBreakWindowText({ logFilePath, focusLogPath }))
      .toEqual({ headline: '52 minutes since your last break', dayLines: countsAlone('3 breaks taken · 0 postponed'), warning: noFocusLog })
  })

  it('counts every press of postpone, and says since you started before any break', async () => {
    await writeLog([
      { time: '2026-10-20T09:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:20:00.000+02:00', event: 'taken', break_type: 'mini', seconds_shown: 20 },
      { time: '2026-10-20T09:30:00.000+02:00', event: 'paused', pause_minutes: 10, break_type: 'long' },
      { time: '2026-10-20T09:40:00.000+02:00', event: 'resumed', paused_minutes: 10 },
      { time: '2026-10-20T09:50:00.000+02:00', event: 'postponed', previous_postpones: 0, break_type: 'long', seconds_shown: 3 },
      { time: '2026-10-20T09:55:00.000+02:00', event: 'postponed', previous_postpones: 1, break_type: 'long', seconds_shown: 4 }
    ])
    expect(longBreakWindowText({ logFilePath, focusLogPath }))
      .toEqual({ headline: '60 minutes since you started', dayLines: countsAlone('0 breaks taken · 2 postponed'), warning: noFocusLog })
  })

  it('says a single break taken in the singular', async () => {
    await writeLog([
      { time: '2026-10-20T09:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:59:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 }
    ])
    expect(longBreakWindowText({ logFilePath, focusLogPath }))
      .toEqual({ headline: '1 minute since your last break', dayLines: countsAlone('1 break taken · 0 postponed'), warning: noFocusLog })
  })
})

describe('long break window day line', () => {
  const threeBreaksOnePostponed = [
    { time: '2026-10-20T06:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
    { time: '2026-10-20T07:30:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 },
    { time: '2026-10-20T08:10:00.000+02:00', event: 'postponed', previous_postpones: 0, break_type: 'long', seconds_shown: 3 },
    { time: '2026-10-20T08:30:00.000+02:00', event: 'natural_break_restarted', idle_seconds: 400 },
    { time: '2026-10-20T09:30:00.000+02:00', event: 'away_break', away_seconds: 2400, cause: 'lock', break_type: 'long' }
  ]

  // The parts of the task-hours day result the day line reads.
  function dayResult ({ start, estimatedStart = null, daySoFar }) {
    return { start, estimated: { start: estimatedStart, end: '10:00' }, daySoFar }
  }

  function dayLines (taskHoursDay) {
    return longBreakWindowText({ logFilePath, focusLogPath, taskHoursDay }).dayLines
  }

  it('says since when the typed Start, how long the day has run with and without breaks, and the break counts', async () => {
    await writeLog(threeBreaksOnePostponed)
    const day = dayResult({ start: '06:00', daySoFar: { spanDuration: '4h 0m', withoutBreaksDuration: '3h 15m' } })
    expect(dayLines(day)).toEqual({
      since: 'Today since 06:00',
      soFar: '4h 0m so far · 3h 15m without breaks >= 30min',
      breakCounts: '3 breaks taken · 1 postponed'
    })
  })

  it('says the Start is the first input when none is typed', async () => {
    await writeLog(threeBreaksOnePostponed)
    const day = dayResult({ start: null, estimatedStart: '06:01', daySoFar: { spanDuration: '3h 59m', withoutBreaksDuration: '3h 14m' } })
    expect(dayLines(day)).toEqual({
      since: 'Today since 06:01 (first input)',
      soFar: '3h 59m so far · 3h 14m without breaks >= 30min',
      breakCounts: '3 breaks taken · 1 postponed'
    })
  })

  it('gives only the break counts with no Start and no first input', async () => {
    await writeLog(threeBreaksOnePostponed)
    expect(dayLines(dayResult({ start: null, daySoFar: null }))).toEqual(countsAlone('3 breaks taken · 1 postponed'))
  })

  it('gives only the break counts when the task-hours day could not be read', async () => {
    await writeLog(threeBreaksOnePostponed)
    expect(dayLines(null)).toEqual(countsAlone('3 breaks taken · 1 postponed'))
  })
})

describe('long break window headline across a restart', () => {
  function headline (workStartedAt) {
    return longBreakWindowText({ logFilePath, focusLogPath, workStartedAt }).headline
  }

  const startedAtEightRestartedAtNineFiftySix = [
    { time: '2026-10-20T08:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
    { time: '2026-10-20T09:56:00.000+02:00', event: 'start', previous_run_ended_cleanly: false }
  ]

  it('counts from when work started today, not from the restart, when no break has ended today', async () => {
    await writeLog([
      { time: '2026-10-19T17:00:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 },
      ...startedAtEightRestartedAtNineFiftySix
    ])
    expect(headline(new Date('2026-10-20T08:15:00.000+02:00').getTime())).toBe('105 minutes since you started')
  })

  it('counts from the last break today, across a restart after it', async () => {
    await writeLog([
      startedAtEightRestartedAtNineFiftySix[0],
      { time: '2026-10-20T09:00:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 },
      startedAtEightRestartedAtNineFiftySix[1]
    ])
    expect(headline(new Date('2026-10-20T08:00:00.000+02:00').getTime())).toBe('60 minutes since your last break')
  })

  it('counts from a break found in the focus log at the restart', async () => {
    await writeLog([
      startedAtEightRestartedAtNineFiftySix[0],
      { time: '2026-10-20T09:00:00.000+02:00', event: 'quit', minutes_to_next_break: 5 }
    ])
    const breakLog = new BreakLog(logFilePath)
    breakLog.recordFoundAwayBreak({ endedAt: Date.parse('2026-10-20T09:40:00.000+02:00'), awayMilliseconds: 900000, cause: 'lock' })
    breakLog.recordStart()
    expect(headline(new Date('2026-10-20T08:00:00.000+02:00').getTime())).toBe('20 minutes since your last break')
  })

  it('counts from when work started when today\'s last break ended before it', async () => {
    await writeLog([
      { time: '2026-10-20T07:30:00.000+02:00', event: 'away_break', away_seconds: 36000, cause: 'suspend', break_type: 'long' },
      ...startedAtEightRestartedAtNineFiftySix
    ])
    expect(headline(new Date('2026-10-20T08:00:00.000+02:00').getTime())).toBe('120 minutes since you started')
  })

  it('says the same in the warning before the break', async () => {
    await writeLog(startedAtEightRestartedAtNineFiftySix)
    expect(longBreakWarning({
      leadMilliseconds: twoMinutes,
      secondsText: 'Long break in 120 seconds',
      logFilePath,
      workStartedAt: new Date('2026-10-20T08:15:00.000+02:00').getTime()
    })).toBe('Long break in 2 minutes. 105 minutes since you started.')
  })
})

describe('long break window warning from the focus log', () => {
  const startedAtEight = [{ time: '2026-10-20T08:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true }]

  async function writeFocusLog (lines) {
    await writeFile(focusLogPath, lines.map(line => JSON.stringify(line)).join('\n') + '\n')
  }

  function focus (clock, windowId, appId, title) {
    return { time: `2026-10-20T${clock}.000+02:00`, event: 'focus', window_id: windowId, app_id: appId, title }
  }

  it('warns when the focus log has nothing since the last break ended', async () => {
    await writeLog([
      ...startedAtEight,
      { time: '2026-10-20T09:30:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 }
    ])
    await writeFocusLog([
      focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      focus('09:12:00', 2, 'firefox.desktop', 'News')
    ])
    expect(longBreakWindowText({ logFilePath, focusLogPath })).toEqual({
      headline: '30 minutes since your last break',
      dayLines: countsAlone('1 break taken · 0 postponed'),
      warning: 'No window data since 09:12. Is the focus-log extension running?'
    })
  })

  it('does not warn when stretchly restarted after the focus log\'s last line', async () => {
    await writeLog([
      ...startedAtEight,
      { time: '2026-10-20T09:59:00.000+02:00', event: 'start', previous_run_ended_cleanly: true }
    ])
    await writeFocusLog([
      focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      focus('09:20:00', 2, 'firefox.desktop', 'News')
    ])
    expect(longBreakWindowText({ logFilePath, focusLogPath, workStartedAt: new Date('2026-10-20T08:00:00.000+02:00').getTime() }))
      .toEqual({ headline: '120 minutes since you started', dayLines: countsAlone('0 breaks taken · 0 postponed'), warning: null })
  })

  it('still warns across a restart when the focus log has nothing since work started', async () => {
    await writeLog([
      { time: '2026-10-20T07:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T09:59:00.000+02:00', event: 'start', previous_run_ended_cleanly: true }
    ])
    await writeFocusLog([focus('07:30:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    expect(longBreakWindowText({ logFilePath, focusLogPath, workStartedAt: new Date('2026-10-20T08:00:00.000+02:00').getTime() }).warning)
      .toBe('No window data since 07:30. Is the focus-log extension running?')
  })

  it('counts as if no start were known when work started later than now, without warning or negative minutes', async () => {
    await writeLog(startedAtEight)
    await writeFocusLog([
      focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      focus('09:20:00', 2, 'firefox.desktop', 'News')
    ])
    const text = longBreakWindowText({ logFilePath, focusLogPath, workStartedAt: new Date('2026-10-20T22:00:00.000+02:00').getTime() })
    expect(text.headline).toBe('120 minutes since you started')
    expect(text.warning).toBeNull()
  })
})

describe('the minutes since the last break', () => {
  it('are never negative, even for a break logged later than now', async () => {
    await writeLog([
      { time: '2026-10-20T08:00:00.000+02:00', event: 'start', previous_run_ended_cleanly: true },
      { time: '2026-10-20T10:05:00.000+02:00', event: 'taken', break_type: 'long', seconds_shown: 300 }
    ])
    expect(longBreakWindowText({ logFilePath, focusLogPath }).headline).toBe('0 minutes since your last break')
  })
})
