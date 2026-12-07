import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import {
  awayEndEvents, awayStartEvents, defaultFocusLogPath, devContainerLabelPrefix, durationText, entryName, focusStretches,
  listedEntries, otherEntryName, readFocusLogSince, sitePart, sshLabelPrefix, vsCodeAppIds
} from './focusLogSummary.js'
import { lineTime, padded } from './logLines.js'

// The choice that takes an entry's time off the working day.
export const notWork = 'not-work'

const listedChatSeconds = 60
// VS Code cuts a chat's title off at about this length, so longer titles sharing it are one chat.
const chatIdentityLength = 25
const quarterHourSeconds = 15 * 60
// Shorter away spells are breaks and thinking, which count as work.
const leftOutProposalSeconds = 30 * 60
const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/

function startOfToday () {
  const midnight = new Date(Date.now())
  midnight.setHours(0, 0, 0, 0)
  return midnight.getTime()
}

// Epoch milliseconds of an `HH:MM` time of day on a `YYYY-MM-DD` date, in local time.
function timeOnDate (date, clock) {
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = clock.split(':').map(Number)
  return new Date(year, month - 1, day, hours, minutes).getTime()
}

function checkedClock (clock, what) {
  if (clock !== null && !clockPattern.test(clock)) throw new Error(`${what} must be a time of day like 09:30, not ${JSON.stringify(clock)}.`)
  return clock
}

function clockOf (epochMilliseconds) {
  const time = new Date(epochMilliseconds)
  return `${padded(time.getHours())}:${padded(time.getMinutes())}`
}

function dateKey (epochMilliseconds) {
  const day = new Date(epochMilliseconds)
  return `${day.getFullYear()}-${padded(day.getMonth() + 1)}-${padded(day.getDate())}`
}

// The editor tab a VS Code title ends with, after the remote label and the folder.
function vsCodeTab (title) {
  if (!title) return null
  const segments = title.split(' - ').filter(segment => segment !== '')
  const isRemote = segments.length > 0 && (segments[0].startsWith(sshLabelPrefix) || segments[0].startsWith(devContainerLabelPrefix))
  const tab = segments.slice(isRemote ? 2 : 1).join(' - ').replace(/^● /, '').trim()
  return tab === '' ? null : tab
}

// A Claude chat's title reads as prose; a file tab is a single word.
function isChat (tab) {
  return tab.includes(' ') || tab.endsWith('…') || tab === 'Claude Code'
}

function chatIdentity (chatTitle) {
  return chatTitle.replace(/…$/, '').slice(0, chatIdentityLength)
}

// The chat title each stretch counts toward, or null outside VS Code. Time on any other
// tab counts toward the chat last focused in the same window and workspace, and toward
// the workspace when there was none.
function chatPerStretch (stretches, entryNames) {
  const lastChatPerWindow = new Map()
  return stretches.map((stretch, index) => {
    if (!vsCodeAppIds.has(stretch.appId)) return null
    const windowKey = JSON.stringify([stretch.windowId, entryNames[index]])
    const tab = vsCodeTab(stretch.title)
    if (tab !== null && isChat(tab)) lastChatPerWindow.set(windowKey, tab)
    return lastChatPerWindow.get(windowKey) ?? null
  })
}

function secondsPerChatPerEntry (stretches, entryNames, chatTitles) {
  const chatsPerEntry = new Map()
  stretches.forEach((stretch, index) => {
    const chatTitle = chatTitles[index]
    if (chatTitle === null) return
    const entry = entryNames[index]
    if (!chatsPerEntry.has(entry)) chatsPerEntry.set(entry, new Map())
    const chats = chatsPerEntry.get(entry)
    const identity = chatIdentity(chatTitle)
    // The first title seen names the chat, so its name holds for the whole day.
    const chat = chats.get(identity) || { name: chatTitle, seconds: 0 }
    chat.seconds += stretch.seconds
    chats.set(identity, chat)
  })
  return chatsPerEntry
}

// The task picked for the listed chat or site part a stretch belongs to, else for its
// entry; null for time on the Other line.
function taskOfStretch (stretch, entry, chatTitle) {
  if (!entry || !('task' in entry)) return null
  let child
  if (entry.chats && chatTitle !== null) {
    child = entry.chats.find(chat => chatIdentity(chat.name) === chatIdentity(chatTitle))
  } else if (entry.parts) {
    const part = sitePart(stretch)
    // A site's parts too short to list are gathered on its rest line.
    child = entry.parts.find(listed => listed.name === part.name) || entry.parts.find(listed => listed.name === part.restName)
  }
  return child && child.task !== null ? child.task : entry.task
}

// The seconds of a stretch that fall inside the intervals.
function secondsWithin (stretch, intervals) {
  const stretchEnd = stretch.startTime + stretch.seconds * 1000
  return intervals.reduce((total, { from, until }) =>
    total + Math.max(0, Math.min(until, stretchEnd) - Math.max(from, stretch.startTime)) / 1000, 0)
}

export default class TaskHours {
  constructor ({ filePath, focusLogPath = defaultFocusLogPath }) {
    this.filePath = filePath
    this.focusLogPath = focusLogPath
  }

  // Read on every request, so a second window or a hand edit is never overwritten with stale data.
  read () {
    if (!existsSync(this.filePath)) return { tasks: [], days: {} }
    return JSON.parse(readFileSync(this.filePath, 'utf8'))
  }

  // Written whole to a temporary file and renamed over the old one, so a crash leaves
  // either the old file or the new one, never half of one.
  write (stored) {
    const temporaryPath = `${this.filePath}.tmp`
    writeFileSync(temporaryPath, JSON.stringify(stored, null, 2) + '\n')
    renameSync(temporaryPath, this.filePath)
  }

  createTask (description) {
    const trimmed = description.trim()
    if (trimmed === '') throw new Error('A task needs a description.')
    const stored = this.read()
    const existing = stored.tasks.find(task => task.description === trimmed && !task.done)
    if (existing) return existing
    const task = { id: stored.tasks.reduce((highest, task) => Math.max(highest, task.id), 0) + 1, description: trimmed, done: false }
    stored.tasks.push(task)
    this.write(stored)
    return task
  }

  markTaskDone (taskId) {
    const stored = this.read()
    const task = stored.tasks.find(candidate => candidate.id === taskId)
    if (!task) throw new Error(`No task with ID ${taskId}.`)
    task.done = true
    this.write(stored)
  }

  // Assigns an entry, or one of its chats or site parts, to a task ID or `notWork`; null
  // clears the choice, so a chat or part goes back to its entry's task.
  assign ({ date, entry, chat = null, part = null, task }) {
    const stored = this.read()
    const day = stored.days[date] || (stored.days[date] = {})
    const assignments = day.assignments || (day.assignments = {})
    const entryAssignment = assignments[entry] || (assignments[entry] = { task: null, chats: {}, parts: {} })
    if (chat !== null) {
      // Keyed like the chat itself, so a choice holds under the cut-off and the full title.
      setOrClear(entryAssignment.chats, chatIdentity(chat), task)
    } else if (part !== null) {
      setOrClear(entryAssignment.parts, part, task)
    } else {
      entryAssignment.task = task
    }
    this.write(stored)
  }

  // Start and End are times of day, `HH:MM`; null clears them.
  setStart ({ date, start }) {
    this.setDayValue(date, 'start', checkedClock(start, 'Start'))
  }

  setEnd ({ date, end }) {
    this.setDayValue(date, 'end', checkedClock(end, 'End'))
  }

  // Replaces the proposed left-out stretches for the day with `[{ from, until }]` in
  // `HH:MM`; null drops the edited list, so the proposal shows again.
  setLeftOut ({ date, stretches }) {
    if (stretches !== null) {
      for (const { from, until } of stretches) {
        checkedClock(from, 'A left-out stretch\'s start')
        checkedClock(until, 'A left-out stretch\'s end')
        if (until <= from) throw new Error(`A left-out stretch must end after it starts, not ${from} to ${until}.`)
      }
    }
    this.setDayValue(date, 'leftOut', stretches === null ? null : stretches.map(({ from, until }) => ({ from, until })))
  }

  setDayValue (date, key, value) {
    const stored = this.read()
    const day = stored.days[date] || (stored.days[date] = {})
    if (value === null) {
      delete day[key]
    } else {
      day[key] = value
    }
    this.write(stored)
  }

  // Today's entries with their chats and site parts, each with its focus seconds and the
  // task picked for it; each task's focus seconds and booked hours; Start, End, the
  // left-out stretches and the day total they make.
  dayResult () {
    const midnight = startOfToday()
    const date = dateKey(midnight)
    const stored = this.read()
    const storedDay = stored.days[date] || {}
    const assignments = storedDay.assignments || {}
    const { lines } = readFocusLogSince(this.focusLogPath, midnight)
    const stretches = focusStretches(lines, { from: midnight, until: Date.now() })
    const desktopNames = new Map()
    const entryNames = stretches.map(stretch => entryName(stretch, desktopNames))
    const chatTitles = chatPerStretch(stretches, entryNames)
    const chatsPerEntry = secondsPerChatPerEntry(stretches, entryNames, chatTitles)

    const entries = listedEntries(stretches).map(({ name, seconds, parts }) => {
      const entry = { name, seconds, duration: durationText(seconds) }
      if (name === otherEntryName) return entry
      const entryAssignment = assignments[name] || { task: null, chats: {}, parts: {} }
      entry.task = entryAssignment.task
      const chats = [...(chatsPerEntry.get(name) || new Map()).values()]
        .filter(chat => chat.seconds >= listedChatSeconds)
        .sort((first, second) => second.seconds - first.seconds)
      if (chats.length > 0) entry.chats = chats.map(chat => childWithTask(chat, entryAssignment.chats, chatIdentity(chat.name)))
      if (parts) entry.parts = parts.map(part => childWithTask(part, entryAssignment.parts, part.name))
      return entry
    })

    const start = storedDay.start ?? null
    const end = storedDay.end ?? null
    const startTime = start === null ? null : timeOnDate(date, start)
    const endTime = end === null ? null : timeOnDate(date, end)
    // A day without both, or with End before Start, books nothing.
    const complete = startTime !== null && endTime !== null && endTime > startTime
    const leftOutIntervals = storedDay.leftOut
      ? storedDay.leftOut.map(({ from, until }) => ({ from: timeOnDate(date, from), until: timeOnDate(date, until) }))
      : complete ? proposedLeftOut(awaySpells(lines, Date.now()), startTime, endTime) : []
    const leftOut = {
      edited: Boolean(storedDay.leftOut),
      stretches: leftOutIntervals.map(({ from, until }) => ({ from: clockOf(from), until: clockOf(until), seconds: (until - from) / 1000 }))
    }
    const working = complete ? workingIntervals(startTime, endTime, leftOutIntervals) : []

    // Focus time is the whole day's; the working time is split by focus within it, so
    // evening use of a task's windows never shifts the split.
    const secondsPerTask = new Map()
    const workingSecondsPerTask = new Map()
    const entryByName = new Map(entries.map(entry => [entry.name, entry]))
    stretches.forEach((stretch, index) => {
      const task = taskOfStretch(stretch, entryByName.get(entryNames[index]), chatTitles[index])
      addSeconds(secondsPerTask, task, stretch.seconds)
      addSeconds(workingSecondsPerTask, task, secondsWithin(stretch, working))
    })

    const dayTotal = complete ? dayTotalOf(working, startTime, endTime, workingSecondsPerTask.get(notWork) || 0) : incompleteDayTotal
    const listedTasks = stored.tasks.filter(task => !task.done || secondsPerTask.has(task.id))
    const quartersPerTask = bookedQuarters(dayTotal.bookedQuarters, listedTasks.map(task => workingSecondsPerTask.get(task.id) || 0))
    const tasks = listedTasks.map((task, index) => {
      const seconds = secondsPerTask.get(task.id) || 0
      return { ...task, seconds, duration: durationText(seconds), bookedHours: quartersPerTask[index] / 4 }
    })
    const notWorkSeconds = secondsPerTask.get(notWork) || 0
    return { date, entries, tasks, notWorkSeconds, notWorkDuration: durationText(notWorkSeconds), start, end, leftOut, dayTotal }
  }
}

function setOrClear (choices, name, task) {
  if (task === null) {
    delete choices[name]
  } else {
    choices[name] = task
  }
}

function childWithTask ({ name, seconds }, choices, choiceKey) {
  return { name, seconds, duration: durationText(seconds), task: choices[choiceKey] ?? null }
}

function addSeconds (secondsPerTask, task, seconds) {
  if (task === null || seconds <= 0) return
  secondsPerTask.set(task, (secondsPerTask.get(task) || 0) + seconds)
}

const incompleteDayTotal = { incomplete: true, spanSeconds: 0, leftOutSeconds: 0, notWorkSeconds: 0, workSeconds: 0, bookedQuarters: 0, bookedHours: 0 }

// The working time is Start to End less the left-out stretches and less the Not work time
// in what remains, rounded to whole quarter hours.
function dayTotalOf (working, startTime, endTime, notWorkSeconds) {
  const spanSeconds = (endTime - startTime) / 1000
  const workingSeconds = intervalsSeconds(working)
  const workSeconds = Math.max(0, workingSeconds - notWorkSeconds)
  const quarters = Math.round(workSeconds / quarterHourSeconds)
  return {
    incomplete: false,
    spanSeconds,
    leftOutSeconds: spanSeconds - workingSeconds,
    notWorkSeconds,
    workSeconds,
    bookedQuarters: quarters,
    bookedHours: quarters / 4
  }
}

function intervalsSeconds (intervals) {
  return intervals.reduce((total, { from, until }) => total + (until - from) / 1000, 0)
}

// Start to End with the left-out stretches cut out, in time order; overlapping stretches
// are cut out once.
function workingIntervals (startTime, endTime, leftOutIntervals) {
  const working = []
  let cursor = startTime
  for (const { from, until } of [...leftOutIntervals].sort((first, second) => first.from - second.from)) {
    if (from > cursor) working.push({ from: cursor, until: Math.min(from, endTime) })
    cursor = Math.max(cursor, until)
    if (cursor >= endTime) break
  }
  if (cursor < endTime) working.push({ from: cursor, until: endTime })
  return working.filter(({ from, until }) => until > from)
}

// The spells the user was idle, locked or suspended, merged where they overlap or touch.
// A spell still open runs until `until`.
function awaySpells (lines, until) {
  const spells = []
  const openAway = new Set()
  let spellStart = null
  const addSpell = (spell) => {
    const previous = spells[spells.length - 1]
    if (previous && spell.from <= previous.until) {
      previous.until = Math.max(previous.until, spell.until)
    } else {
      spells.push(spell)
    }
  }
  for (const line of lines) {
    if (awayStartEvents[line.event]) {
      openAway.add(awayStartEvents[line.event])
      if (spellStart === null) spellStart = lineTime(line)
    } else if (awayEndEvents[line.event]) {
      openAway.delete(awayEndEvents[line.event])
      if (openAway.size === 0 && spellStart !== null) {
        addSpell({ from: spellStart, until: lineTime(line) })
        spellStart = null
      }
    }
  }
  if (spellStart !== null) addSpell({ from: spellStart, until })
  return spells
}

// Away spells cut to Start and End that still run 30 minutes or more.
function proposedLeftOut (spells, startTime, endTime) {
  return spells
    .map(({ from, until }) => ({ from: Math.max(from, startTime), until: Math.min(until, endTime) }))
    .filter(({ from, until }) => (until - from) / 1000 >= leftOutProposalSeconds)
}

// Splits whole quarters over the shares: each share gets its whole quarters, and the
// quarters left go to the largest remainders, so the parts always add up to the total.
function bookedQuarters (totalQuarters, shares) {
  const shareTotal = shares.reduce((total, share) => total + share, 0)
  if (shareTotal === 0) return shares.map(() => 0)
  const exact = shares.map(share => totalQuarters * share / shareTotal)
  const quarters = exact.map(Math.floor)
  const remaining = totalQuarters - quarters.reduce((total, quarter) => total + quarter, 0)
  const byRemainder = exact.map((value, index) => index)
    .sort((first, second) => (exact[second] - quarters[second]) - (exact[first] - quarters[first]))
  for (const index of byRemainder.slice(0, remaining)) quarters[index] += 1
  return quarters
}
