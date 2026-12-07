import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import {
  awaySpells, clockText, defaultFocusLogPath, devContainerLabelPrefix, durationText, entryName, firstInputClock,
  focusStretches, jitsiEntryName, jitsiRoomOf, listedEntries, otherEntryName, readFocusLogSince, sitePart, sshLabelPrefix,
  vsCodeAppIds
} from './focusLogSummary.js'
import { lineTime, padded } from './logLines.js'

// The choice that takes an entry's time off the working day.
export const notWork = 'not-work'

const listedChatSeconds = 60
// VS Code cuts a chat's title off at about this length, so longer titles sharing it are one chat.
const chatIdentityLength = 25
const quarterHourSeconds = 15 * 60
const quartersPerHour = 4
// Shorter away spells are breaks and thinking, which count as work.
const leftOutProposalSeconds = 30 * 60

// Epoch milliseconds of an `HH:MM` time of day on a `YYYY-MM-DD` date, or on the date
// `daysLater` from it, in local time. Days are counted by calendar, so a day with a clock
// change still starts at midnight.
function timeOnDate (date, clock, daysLater = 0) {
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = clock.split(':').map(Number)
  return new Date(year, month - 1, day + daysLater, hours, minutes).getTime()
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

function secondsWithin (interval, intervals) {
  return intervals.reduce((total, { from, until }) =>
    total + Math.max(0, Math.min(until, interval.until) - Math.max(from, interval.from)) / 1000, 0)
}

function stretchInterval (stretch) {
  return { from: stretch.startTime, until: stretch.startTime + stretch.seconds * 1000 }
}

// Jitsi room names are case-insensitive, and a room shows as its lowercase address while
// its page loads.
function callIdentity (room) {
  return room.toLowerCase()
}

// The task picked for a call's room under any spelling of it, the call's own spelling first.
function roomChoice (assignedParts, call) {
  if (call.name in assignedParts) return assignedParts[call.name]
  const spelling = Object.keys(assignedParts).find(part => callIdentity(part) === call.identity)
  return spelling === undefined ? null : assignedParts[spelling]
}

// A call ends at the end of its last focus too, so a call watched in a focused tab that logs
// nothing new is not cut short. The page title replaces the address once the page loads, so
// the last form of a room's name seen names it.
function proposedCalls (lines, stretches, { from, until }) {
  const callsByIdentity = new Map()
  const extendCall = (room, focusedWindow, firstTime, lastTime) => {
    const identity = callIdentity(room)
    const call = callsByIdentity.get(identity) || { identity, from: firstTime, until: lastTime }
    callsByIdentity.set(identity, { ...call, name: room, window: focusedWindow, until: Math.max(call.until, lastTime) })
  }
  for (const line of lines) {
    const time = lineTime(line)
    if ((line.event !== 'focus' && line.event !== 'title') || time < from || time >= until) continue
    const focusedWindow = { appId: line.app_id, title: line.title }
    const room = jitsiRoomOf(focusedWindow)
    if (room) extendCall(room, focusedWindow, time, time)
  }
  for (const stretch of stretches) {
    const room = jitsiRoomOf(stretch)
    const { from: stretchStart, until: stretchEnd } = stretchInterval(stretch)
    if (room) extendCall(room, stretch, stretchStart, Math.min(stretchEnd, until))
  }
  return [...callsByIdentity.values()].sort((first, second) => first.from - second.from)
}

export default class TaskHours {
  // `focusOnlyJitsiRooms` returns the rooms counted by focus like any other window, read on
  // every request so a changed setting applies at once.
  constructor ({ filePath, focusLogPath = defaultFocusLogPath, focusOnlyJitsiRooms = () => [] }) {
    this.filePath = filePath
    this.focusLogPath = focusLogPath
    this.focusOnlyJitsiRooms = focusOnlyJitsiRooms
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
    const sameDescription = stored.tasks.filter(task => task.description === trimmed)
    const open = sameDescription.find(task => !task.done)
    if (open) return open
    // A done task is left out of the pickers, so typing it again is how it is picked again.
    const done = sameDescription.at(-1)
    if (done) {
      done.done = false
      this.write(stored)
      return done
    }
    const task = { id: stored.tasks.reduce((highest, task) => Math.max(highest, task.id), 0) + 1, description: trimmed, done: false }
    stored.tasks.push(task)
    this.write(stored)
    return task
  }

  markTaskDone (taskId) {
    const stored = this.read()
    storedTask(stored, taskId).done = true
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

  // Stores the time of day the work started, typed as hours and minutes; empty text or
  // null clears it.
  setStart ({ date, start }) {
    this.setDayValue(date, 'start', typedTimeOfDay(start))
  }

  setEnd ({ date, end }) {
    this.setDayValue(date, 'end', typedTimeOfDay(end))
  }

  // Replaces the proposed left-out stretches for the day with `[{ from, until }]`, typed
  // like Start; null drops the edited list, so the proposal shows again.
  setLeftOut ({ date, stretches }) {
    const parsed = stretches === null
      ? null
      : stretches.map(({ from, until }) => ({ from: parsedTimeOfDay(from), until: parsedTimeOfDay(until) }))
    for (const { from, until } of parsed || []) {
      if (until <= from) throw new Error(`A left-out stretch must end after it starts, not ${from} to ${until}.`)
    }
    this.setDayValue(date, 'leftOut', parsed)
  }

  // Stores a call's start and end for the day, typed like Start; null or empty text leaves
  // that end at the time proposed from the log.
  setCallTimes ({ date, call, start, end }) {
    const editedTimes = { start: typedTimeOfDay(start), end: typedTimeOfDay(end) }
    if (editedTimes.start !== null || editedTimes.end !== null) {
      const proposal = editedTimes.start === null || editedTimes.end === null ? this.proposedCall(date, call) : null
      const startTime = editedTimes.start === null ? proposal.from : timeOnDate(date, editedTimes.start)
      const endTime = editedTimes.end === null ? proposal.until : timeOnDate(date, editedTimes.end)
      if (endTime <= startTime) {
        throw new Error(`A call must end after it starts, not ${clockText(startTime)} to ${clockText(endTime)}.`)
      }
    }
    const stored = this.read()
    const day = stored.days[date] || (stored.days[date] = {})
    const calls = day.calls || (day.calls = {})
    if (editedTimes.start === null && editedTimes.end === null) {
      delete calls[callIdentity(call)]
      if (Object.keys(calls).length === 0) delete day.calls
    } else {
      calls[callIdentity(call)] = Object.fromEntries(Object.entries(editedTimes).filter(([, time]) => time !== null))
    }
    this.write(stored)
  }

  proposedCall (date, room) {
    const midnight = timeOnDate(date, '00:00')
    const dayEnd = Math.min(Date.now(), timeOnDate(date, '00:00', 1))
    const { lines } = readFocusLogSince(this.focusLogPath, midnight, dayEnd)
    const stretches = focusStretches(lines, { from: midnight, until: dayEnd })
    const proposal = proposedCalls(lines, stretches, { from: midnight, until: dayEnd })
      .find(candidate => candidate.identity === callIdentity(room))
    if (!proposal) throw new Error(`No call in room ${room} on ${date}.`)
    return proposal
  }

  // Fixes a task's booked hours for the day, typed as decimal hours and kept as whole
  // quarter hours; empty text or null clears it, so the task goes back to its share.
  setBookedHours ({ date, task, hours }) {
    const stored = this.read()
    storedTask(stored, task)
    const quarters = typedQuarters(hours)
    const day = stored.days[date] || (stored.days[date] = {})
    const handSetQuartersPerTask = day.handSetQuartersPerTask || (day.handSetQuartersPerTask = {})
    if (quarters === null) {
      delete handSetQuartersPerTask[task]
      if (Object.keys(handSetQuartersPerTask).length === 0) delete day.handSetQuartersPerTask
    } else {
      handSetQuartersPerTask[task] = quarters
    }
    this.write(stored)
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

  // A day's entries with their chats and site parts, each with its focus seconds and the
  // task picked for it; each task's focus seconds and booked hours; Start, End, the
  // left-out stretches and the day total they make. The day is today when `date` is null,
  // else the earlier day it names as `YYYY-MM-DD`.
  dayResult ({ date: requestedDate = null } = {}) {
    // Read once, so a request running across midnight sees one today.
    const now = Date.now()
    const today = dateKey(now)
    const date = requestedDate ?? today
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`"${date}" is not a date; give it as YYYY-MM-DD.`)
    if (date > today) throw new Error(`${date} is after today.`)
    const isToday = date === today
    const midnight = timeOnDate(date, '00:00')
    // An earlier day ends at the midnight that closes it: focus and away spells still open then stop there.
    const dayEnd = isToday ? now : timeOnDate(date, '00:00', 1)
    const stored = this.read()
    const storedDay = stored.days[date] || {}
    const assignments = storedDay.assignments || {}
    const { lines } = readFocusLogSince(this.focusLogPath, midnight, dayEnd)
    const stretches = focusStretches(lines, { from: midnight, until: dayEnd })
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
    const entryByName = new Map(entries.map(entry => [entry.name, entry]))
    const { calls, callIntervals, callSegments } = this.bookedCalls({ date, lines, stretches, midnight, dayEnd, storedDay, entryByName })
    // Idle time in a call is listening to it, so it is never proposed as left out.
    const awayFromWork = mergedIntervals([
      ...awaySpells(lines, dayEnd, ['lock', 'suspend']),
      ...awaySpells(lines, dayEnd, ['idle']).flatMap(idle => workingIntervals(idle.from, idle.until, callIntervals))
    ])
    const leftOutIntervals = storedDay.leftOut
      ? storedDay.leftOut.map(({ from, until }) => ({ from: timeOnDate(date, from), until: timeOnDate(date, until) }))
      : complete ? proposedLeftOut(awayFromWork, startTime, endTime) : []
    const leftOut = {
      edited: Boolean(storedDay.leftOut),
      stretches: leftOutIntervals.map(({ from, until }) => {
        const seconds = (until - from) / 1000
        return { from: clockText(from), until: clockText(until), seconds, duration: durationText(seconds) }
      })
    }
    const working = complete ? workingIntervals(startTime, endTime, leftOutIntervals) : []

    // Focus time is the whole day's; the working time is split by focus within it, so
    // evening use of a task's windows never shifts the split. A call takes every second
    // of itself from whichever window had focus.
    const secondsPerTask = new Map()
    const workingSecondsPerTask = new Map()
    const addTime = (task, interval) => {
      addSeconds(secondsPerTask, task, (interval.until - interval.from) / 1000)
      addSeconds(workingSecondsPerTask, task, secondsWithin(interval, working))
    }
    stretches.forEach((stretch, index) => {
      const task = taskOfStretch(stretch, entryByName.get(entryNames[index]), chatTitles[index])
      const { from, until } = stretchInterval(stretch)
      for (const outsideCalls of workingIntervals(from, until, callIntervals)) addTime(task, outsideCalls)
    })
    for (const segment of callSegments) addTime(segment.task, segment)

    const handSetQuartersPerTask = storedDay.handSetQuartersPerTask || {}
    const listedTasks = stored.tasks.filter(task => !task.done || secondsPerTask.has(task.id) || task.id in handSetQuartersPerTask)
    const handSetQuarters = listedTasks.map(task => handSetQuartersPerTask[task.id] ?? null)
    // A hand-set task takes no share of the rest of the day.
    const shares = listedTasks.map((task, index) => handSetQuarters[index] === null ? workingSecondsPerTask.get(task.id) || 0 : 0)
    const dayTotal = complete ? dayTotalOf(working, startTime, endTime, workingSecondsPerTask.get(notWork) || 0) : incompleteDayTotal()
    const handSetTotal = handSetQuarters.reduce((total, quarters) => total + (quarters ?? 0), 0)
    const restQuarters = complete ? Math.max(0, dayTotal.bookedQuarters - handSetTotal) : 0
    dayTotal.handSetExceeds = complete && handSetTotal > dayTotal.bookedQuarters
    // With no task to split it over, the rest of the day total would vanish from the tasks unnoticed.
    dayTotal.bookedToNoTask = restQuarters > 0 && shares.every(share => share === 0)
    const quartersPerTask = bookedQuarters(restQuarters, shares)
    const tasks = listedTasks.map((task, index) => {
      const seconds = secondsPerTask.get(task.id) || 0
      const taskHandSetQuarters = handSetQuarters[index]
      // A day that books nothing books nothing to hand-set tasks either.
      const quarters = taskHandSetQuarters === null ? quartersPerTask[index] : complete ? taskHandSetQuarters : 0
      return {
        ...task,
        seconds,
        duration: durationText(seconds),
        bookedHours: hoursOf(quarters),
        handSetHours: taskHandSetQuarters === null ? null : hoursOf(taskHandSetQuarters)
      }
    })
    const notWorkSeconds = secondsPerTask.get(notWork) || 0
    const firstInput = firstInputClock(lines, midnight)
    const previousDate = dateKey(timeOnDate(date, '00:00', -1))
    // The view never steps past today.
    const nextDate = isToday ? null : dateKey(timeOnDate(date, '00:00', 1))
    return { date, isToday, previousDate, nextDate, start, end, firstInput, leftOut, dayTotal, entries, calls, tasks, notWorkSeconds, notWorkDuration: durationText(notWorkSeconds) }
  }

  // A meeting listened to is booked in full, so idle time stays in a call and only a lock
  // or suspend comes off it. A second inside two calls goes to the later one only.
  bookedCalls ({ date, lines, stretches, midnight, dayEnd, storedDay, entryByName }) {
    const focusOnly = new Set(this.focusOnlyJitsiRooms().map(callIdentity))
    const editedTimesPerCall = storedDay.calls || {}
    const assignedParts = ((storedDay.assignments || {})[jitsiEntryName] || {}).parts || {}
    const calls = proposedCalls(lines, stretches, { from: midnight, until: dayEnd })
      .filter(call => !focusOnly.has(call.identity))
      .map(call => {
        const editedTimes = editedTimesPerCall[call.identity] || {}
        const bookedFrom = editedTimes.start ? timeOnDate(date, editedTimes.start) : call.from
        // An end typed ahead books nothing that has not happened yet.
        const bookedUntil = Math.min(editedTimes.end ? timeOnDate(date, editedTimes.end) : call.until, dayEnd)
        return {
          ...call,
          bookedFrom,
          // A hand-edited file could still invert a call, and an inverted one would book its span twice.
          bookedUntil: Math.max(bookedFrom, bookedUntil),
          edited: Boolean(editedTimes.start || editedTimes.end),
          // The call's own choice holds even when its room is too short to list in the usage list.
          task: roomChoice(assignedParts, call) ?? taskOfStretch(call.window, entryByName.get(jitsiEntryName), null)
        }
      })
    const away = awaySpells(lines, dayEnd, ['lock', 'suspend'])
    const claimed = []
    const callSegments = []
    const secondsPerCall = new Map()
    for (const call of [...calls].sort((first, second) => second.bookedFrom - first.bookedFrom)) {
      const segments = workingIntervals(call.bookedFrom, call.bookedUntil, [...claimed, ...away])
      claimed.push({ from: call.bookedFrom, until: call.bookedUntil })
      secondsPerCall.set(call.identity, intervalsSeconds(segments))
      callSegments.push(...segments.map(segment => ({ ...segment, task: call.task })))
    }
    return {
      callIntervals: claimed,
      callSegments: callSegments.sort((first, second) => first.from - second.from),
      calls: calls.map(call => {
        const seconds = secondsPerCall.get(call.identity)
        return {
          name: call.name,
          // The usage list entry whose site part for the room holds the call's task.
          entry: jitsiEntryName,
          start: clockText(call.bookedFrom),
          end: clockText(call.bookedUntil),
          proposed: { start: clockText(call.from), end: clockText(call.until) },
          edited: call.edited,
          seconds,
          duration: durationText(seconds),
          task: call.task
        }
      })
    }
  }
}

function typedTimeOfDay (typed) {
  return typed === null || typed.trim() === '' ? null : parsedTimeOfDay(typed)
}

function parsedTimeOfDay (typed) {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(typed.trim())
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
    throw new Error(`"${typed}" is not a time of day; type it as hours and minutes, like 08:30.`)
  }
  return `${padded(Number(match[1]))}:${match[2]}`
}

// Whole quarter hours in hours typed with a decimal point or comma, or given as a number;
// null for empty text or null.
function typedQuarters (typed) {
  if (typed === null) return null
  const text = String(typed).trim().replace(',', '.')
  if (text === '') return null
  const hours = Number(text)
  if (!/^\d*\.?\d+$|^\d+\.$/.test(text) || !Number.isFinite(hours)) {
    throw new Error(`"${typed}" is not a number of hours; type it like 2.5.`)
  }
  return Math.round(hours * quartersPerHour)
}

function hoursOf (quarters) {
  return quarters / quartersPerHour
}

function storedTask (stored, taskId) {
  const task = stored.tasks.find(candidate => candidate.id === taskId)
  if (!task) throw new Error(`No task with ID ${taskId}.`)
  return task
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

function incompleteDayTotal () {
  return { incomplete: true, ...withDurations({ spanSeconds: 0, leftOutSeconds: 0, notWorkSeconds: 0, workSeconds: 0 }), bookedQuarters: 0, bookedHours: 0 }
}

// Adds `spanDuration` beside `spanSeconds` and so on, as the windows show them.
function withDurations (secondsByName) {
  const named = { ...secondsByName }
  for (const [name, seconds] of Object.entries(secondsByName)) named[name.replace(/Seconds$/, 'Duration')] = durationText(seconds)
  return named
}

// The working time is Start to End less the left-out stretches and less the Not work time
// in what remains, rounded to whole quarter hours.
function dayTotalOf (working, startTime, endTime, notWorkSeconds) {
  const spanSeconds = (endTime - startTime) / 1000
  const workingSeconds = intervalsSeconds(working)
  const workSeconds = Math.max(0, workingSeconds - notWorkSeconds)
  const quarters = Math.round(workSeconds / quarterHourSeconds)
  return {
    incomplete: false,
    ...withDurations({ spanSeconds, leftOutSeconds: spanSeconds - workingSeconds, notWorkSeconds, workSeconds }),
    bookedQuarters: quarters,
    bookedHours: hoursOf(quarters)
  }
}

// Intervals that overlap or touch joined into one, in time order.
function mergedIntervals (intervals) {
  const merged = []
  for (const { from, until } of [...intervals].sort((first, second) => first.from - second.from)) {
    const previous = merged[merged.length - 1]
    if (previous && from <= previous.until) {
      previous.until = Math.max(previous.until, until)
    } else {
      merged.push({ from, until })
    }
  }
  return merged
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
