import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import log from 'electron-log/main.js'
import {
  awaySpells, clockText, defaultFocusLogPath, durationText, extensionQuestion, firstInputClock, focusStretches,
  jitsiEntryName, jitsiRoomOf, listedEntries, mergedIntervals, otherEntryName, readFocusLogSince, sitePart,
  shortestListedSeconds, tabPart, terminalWindowPart, usageEntryNames, vsCodeAppIds, vsCodeTab
} from './focusLogSummary.js'
import { lineTime, padded } from './logLines.js'

// The choice that takes an entry's time off the working day.
export const notWork = 'not-work'

// VS Code cuts a chat's title off at about this length, so longer titles sharing it are one chat.
const chatIdentityLength = 25
const minutesPerHour = 60
const quarterHourMinutes = 15
const quarterHourSeconds = quarterHourMinutes * 60
const quartersPerHour = 4
// Shorter away spells are breaks and thinking, which count as work.
const leftOutProposalSeconds = 30 * 60

// Days are counted by calendar, not by 24 hours, so a day with a clock change still starts
// at midnight.
function timeOnDate (date, clock, daysLater = 0) {
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = clock.split(':').map(Number)
  return new Date(year, month - 1, day + daysLater, hours, minutes).getTime()
}

function dateKey (epochMilliseconds) {
  const day = new Date(epochMilliseconds)
  return `${day.getFullYear()}-${padded(day.getMonth() + 1)}-${padded(day.getDate())}`
}

// A Claude chat's title reads as prose; a file tab is a single word.
function isChat (tab) {
  return tab.includes(' ') || tab.endsWith('…') || tab === 'Claude Code'
}

function chatIdentity (chatTitle) {
  return chatTitle.replace(/…$/, '').slice(0, chatIdentityLength)
}

// A file tab is worked on for the chat last focused in its window and workspace, so its
// time counts toward that chat; null when there was none, or outside VS Code.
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

// The task picked for the listed chat, site part, page or terminal window a stretch belongs to, else for its
// entry. An entry under Other takes its own task, else Other's, and none of its chats or
// parts; one too short to show on Other's rows takes Other's.
function taskOfStretch (stretch, entryName, chatTitle, entryByName) {
  if (entryName === null) return null
  const entry = entryByName.get(entryName)
  if (!entry) {
    const other = entryByName.get(otherEntryName)
    if (!other) return null
    const entryUnderOther = other.children.find(candidate => candidate.name === entryName)
    return entryUnderOther?.task ?? other.task
  }
  let chatOrPart
  if (entry.chats && chatTitle !== null) {
    chatOrPart = entry.chats.find(chat => chatIdentity(chat.name) === chatIdentity(chatTitle))
  } else if (entry.parts) {
    const part = sitePart(stretch) || tabPart(stretch) || terminalWindowPart(stretch)
    // Parts too short to list are gathered on the entry's rest line.
    chatOrPart = entry.parts.find(listed => listed.key === part.key) || entry.parts.find(listed => listed.key === part.restKey)
  }
  return chatOrPart && chatOrPart.task !== null ? chatOrPart.task : entry.task
}

// The parts of `intervals` inside `bounds`.
function clipped (intervals, bounds) {
  return intervals
    .map(({ from, until }) => ({ from: Math.max(from, bounds.from), until: Math.min(until, bounds.until) }))
    .filter(({ from, until }) => until > from)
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

// A call runs to the end of its last focus, since a focused tab may log nothing new. The
// last spelling seen names a room, because the page title replaces its address.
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
  // `backupFolder` receives a copy of the file once a day; none is made when it is null.
  constructor ({ filePath, focusLogPath = defaultFocusLogPath, focusOnlyJitsiRooms = () => [], backupFolder = null }) {
    this.filePath = filePath
    this.backupFolder = backupFolder
    this.focusLogPath = focusLogPath
    this.focusOnlyJitsiRooms = focusOnlyJitsiRooms
  }

  // Read on every request, so a second window or a hand edit is never overwritten with stale data.
  #read () {
    if (!existsSync(this.filePath)) return { lastTaskId: 0, days: {} }
    const stored = JSON.parse(readFileSync(this.filePath, 'utf8'))
    if (!Array.isArray(stored.tasks)) return stored
    this.#copyBeforePerDayTasks()
    const converted = withTasksPerDay(stored)
    this.#write(converted)
    return converted
  }

  // The way back from the conversion to tasks per day, so the first copy is the one kept. Without
  // it the conversion does not go ahead.
  #copyBeforePerDayTasks () {
    if (this.backupFolder === null) {
      throw new Error(`Not giving each day its own tasks in ${this.filePath}: no backup folder to copy it to first.`)
    }
    const copyPath = join(this.backupFolder, 'task-hours-before-per-day-tasks.json')
    const failed = (error) => new Error(`Could not copy ${this.filePath} to ${copyPath} before giving each day its own tasks: ${error.message}`)
    // Made in a step of its own: EEXIST from the copy means the copy is already kept, but EEXIST
    // from making the folder means a file stands in its place.
    try {
      mkdirSync(this.backupFolder, { recursive: true })
    } catch (error) {
      throw failed(error)
    }
    try {
      copyFileSync(this.filePath, copyPath, constants.COPYFILE_EXCL)
    } catch (error) {
      if (error.code !== 'EEXIST') throw failed(error)
    }
  }

  // Written whole to a temporary file and renamed over the old one, so a crash leaves
  // either the old file or the new one, never half of one.
  #write (stored) {
    this.#backUpToday()
    const temporaryPath = `${this.filePath}.tmp`
    writeFileSync(temporaryPath, JSON.stringify(stored, null, 2) + '\n')
    renameSync(temporaryPath, this.filePath)
  }

  // The day's first copy is the one kept, so it holds the file as the day found it. A failed
  // copy is logged and the write goes ahead, since losing today's edit is worse than a missed backup.
  #backUpToday () {
    if (this.backupFolder === null || !existsSync(this.filePath)) return
    const backupPath = join(this.backupFolder, `task-hours-${dateKey(Date.now())}.json`)
    try {
      mkdirSync(this.backupFolder, { recursive: true })
      copyFileSync(this.filePath, backupPath, constants.COPYFILE_EXCL)
    } catch (error) {
      if (error.code !== 'EEXIST') log.warn(`Stretchly: could not back up ${this.filePath} to ${backupPath}: ${error.message}`)
    }
  }

  // Adds a task to the day, today when `date` is null. A description the day already has
  // returns that day's task.
  addTask ({ date = null, description }) {
    const trimmed = requiredDescription(description)
    const stored = this.#read()
    const day = storedDayOf(stored, date ?? dateKey(Date.now()))
    const tasks = day.tasks || (day.tasks = [])
    const existing = tasks.find(task => task.description === trimmed)
    if (existing) return existing
    // One counter for the whole file, so an ID names one task on one day.
    stored.lastTaskId = (stored.lastTaskId ?? 0) + 1
    const task = { id: stored.lastTaskId, description: trimmed }
    tasks.push(task)
    this.#write(stored)
    return task
  }

  // Refused when another task of the day has the description, so the export never has two
  // rows with one description on a day.
  renameTask ({ date, task: taskId, description }) {
    const trimmed = requiredDescription(description)
    const stored = this.#read()
    const day = storedDayOf(stored, date)
    const task = storedTask(day, taskId, date)
    if (day.tasks.some(other => other.id !== taskId && other.description === trimmed)) {
      throw new Error(`A task "${trimmed}" already exists on ${date}.`)
    }
    task.description = trimmed
    this.#write(stored)
  }

  // Whatever the day assigned to the task goes back to no task, so nothing points at a task that is gone.
  removeTask ({ date, task: taskId }) {
    const stored = this.#read()
    const day = storedDayOf(stored, date)
    const task = storedTask(day, taskId, date)
    day.tasks = day.tasks.filter(other => other !== task)
    for (const assignment of Object.values(day.assignments || {})) {
      if (assignment.task === taskId) assignment.task = null
      for (const choices of [assignment.chats || {}, assignment.parts || {}]) {
        for (const [name, chosen] of Object.entries(choices)) if (chosen === taskId) delete choices[name]
      }
    }
    setOrClearInDay(day, 'handSetQuartersPerTask', taskId, null)
    this.#write(stored)
  }

  // Assigns an entry, or one of its chats or site parts, to a task ID or `notWork`; null
  // clears the choice, so a chat or part goes back to its entry's task.
  assign ({ date, entry, chat = null, part = null, task }) {
    const stored = this.#read()
    const day = storedDayOf(stored, date)
    if (typeof task === 'number') storedTask(day, task, date)
    const assignments = day.assignments || (day.assignments = {})
    const entryAssignment = assignments[entry] || (assignments[entry] = emptyAssignment())
    if (chat !== null) {
      // Keyed like the chat itself, so a choice holds under the cut-off and the full title.
      setOrClear(entryAssignment.chats, chatIdentity(chat), task)
    } else if (part !== null) {
      setOrClear(entryAssignment.parts, part, task)
    } else {
      entryAssignment.task = task
    }
    this.#write(stored)
  }

  // Stores the time of day the work started, typed as hours and minutes; empty text or
  // null clears it.
  setStart ({ date, start }) {
    this.#setDayValue(date, 'start', typedTimeOfDay(start))
  }

  setEnd ({ date, end }) {
    this.#setDayValue(date, 'end', typedTimeOfDay(end))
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
    this.#setDayValue(date, 'leftOut', parsed)
  }

  // Stores the day's breaks as one amount, typed like `1h`, `45` or `1:15`, which then
  // replaces the left-out stretches; null or empty text drops it, so the stretches count again.
  setBreaks ({ date, breaks }) {
    this.#setDayValue(date, 'breakMinutes', breaks === null || breaks.trim() === '' ? null : parsedMinutes(breaks))
  }

  // Stores a call's start and end for the day, typed like Start; null or empty text leaves
  // that end at the time proposed from the log.
  setCallTimes ({ date, call, start, end }) {
    const editedTimes = { start: typedTimeOfDay(start), end: typedTimeOfDay(end) }
    if (editedTimes.start !== null || editedTimes.end !== null) {
      const proposal = editedTimes.start === null || editedTimes.end === null ? this.#proposedCall(date, call) : null
      const startTime = editedTimes.start === null ? proposal.from : timeOnDate(date, editedTimes.start)
      const endTime = editedTimes.end === null ? proposal.until : timeOnDate(date, editedTimes.end)
      if (endTime <= startTime) {
        throw new Error(`A call must end after it starts, not ${clockText(startTime)} to ${clockText(endTime)}.`)
      }
    }
    const stored = this.#read()
    const edited = editedTimes.start === null && editedTimes.end === null
      ? null
      : Object.fromEntries(Object.entries(editedTimes).filter(([, time]) => time !== null))
    setOrClearInDay(storedDayOf(stored, date), 'calls', callIdentity(call), edited)
    this.#write(stored)
  }

  #proposedCall (date, room) {
    const midnight = timeOnDate(date, '00:00')
    const dayEnd = Math.min(Date.now(), timeOnDate(date, '00:00', 1))
    const { lines } = readFocusLogSince(this.focusLogPath, midnight, dayEnd)
    const stretches = focusStretches(lines, { from: midnight, until: dayEnd })
    const proposal = proposedCalls(lines, stretches, { from: midnight, until: dayEnd })
      .find(candidate => candidate.identity === callIdentity(room))
    if (!proposal) throw new Error(`No call in room ${room} on ${date}.`)
    return proposal
  }

  // Fixes a task's booked hours for the day, typed like `1h30`, `45m` or `1.5` and kept as
  // whole quarter hours; empty text or null clears it, so the task goes back to its share.
  setBookedHours ({ date, task, hours }) {
    const stored = this.#read()
    const day = storedDayOf(stored, date)
    storedTask(day, task, date)
    const quarters = typedQuarters(hours)
    setOrClearInDay(day, 'handSetQuartersPerTask', task, quarters)
    this.#write(stored)
  }

  #setDayValue (date, key, value) {
    const stored = this.#read()
    const day = storedDayOf(stored, date)
    if (value === null) {
      delete day[key]
    } else {
      day[key] = value
    }
    this.#write(stored)
  }

  // When work started today, in epoch milliseconds: the Start typed for today, else the
  // log's first input today, else null. A Start later than now cannot be when work started,
  // so it is passed over like a missing one.
  workStartedAt () {
    const now = Date.now()
    const today = dateKey(now)
    const midnight = timeOnDate(today, '00:00')
    const start = (this.#read().days[today] || {}).start ?? null
    if (start !== null && timeOnDate(today, start) <= now) return timeOnDate(today, start)
    const firstInput = firstInputClock(readFocusLogSince(this.focusLogPath, midnight, now).lines, midnight)
    return firstInput === null ? null : timeOnDate(today, firstInput)
  }

  // Booked hours from `from` to `until`, both `YYYY-MM-DD`, as a CSV in the shape of Clockify's
  // Detailed report, which is what the employer's Admin Center imports. Days after today are
  // skipped. An incomplete day books nothing, and neither does one whose Start or End is only
  // estimated, so one with window data is named for the user to fix.
  hoursExport ({ from, until, user, email }) {
    const today = dateKey(Date.now())
    const lastDate = until < today ? until : today
    const lines = [clockifyHeader]
    const incompleteDays = []
    for (let date = from; date <= lastDate; date = dateKey(timeOnDate(date, '00:00', 1))) {
      const day = this.dayResult({ date })
      if (day.dayTotal.incomplete || day.dayTotal.estimated) {
        if (day.entries.length > 0) incompleteDays.push(date)
        continue
      }
      for (const task of day.tasks.filter(task => task.bookedHours > 0)) {
        lines.push(clockifyRow({ date, description: task.description, hours: task.bookedHours, user, email }))
      }
    }
    return { csv: lines.map(fields => fields.map(csvField).join(',') + '\r\n').join(''), incompleteDays }
  }

  // Everything the windows show of a day: today when `date` is null, else the `YYYY-MM-DD` it names.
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
    const stored = this.#read()
    const storedDay = stored.days[date] || {}
    const assignments = storedDay.assignments || {}
    const { lines } = readFocusLogSince(this.focusLogPath, midnight, dayEnd)
    const stretches = focusStretches(lines, { from: midnight, until: dayEnd })
    const entryNames = usageEntryNames(stretches)
    const chatTitles = chatPerStretch(stretches, entryNames)
    const chatsPerEntry = secondsPerChatPerEntry(stretches, entryNames, chatTitles)

    const entries = listedEntries(stretches).map(({ name, seconds, partsOf, parts, children }) => {
      const entryAssignment = assignments[name] || emptyAssignment()
      const entry = { name, seconds, duration: durationText(seconds), task: entryAssignment.task }
      if (children) {
        entry.children = children
          .filter(child => child.seconds >= shortestListedSeconds)
          .map(child => ({ ...child, key: child.name, duration: durationText(child.seconds), task: assignments[child.name]?.task ?? null }))
        // What an entry under Other without a task of its own follows.
        if (entry.children.length > 0) entry.childrenFollow = 'Other'
        return entry
      }
      const chats = [...(chatsPerEntry.get(name) || new Map()).values()]
        .filter(chat => chat.seconds >= shortestListedSeconds)
        .sort((first, second) => second.seconds - first.seconds)
      // A chat is assigned by its title, which `assign` keys like the chat itself.
      if (chats.length > 0) entry.chats = chats.map(chat => childWithTask({ ...chat, key: chat.name }, entryAssignment.chats, chatIdentity(chat.name)))
      if (parts) entry.parts = parts.map(part => childWithTask(part, entryAssignment.parts, part.key))
      // What a chat, part, page or terminal window without a task of its own follows.
      if (entry.chats) entry.childrenFollow = 'workspace'
      else if (entry.parts) entry.childrenFollow = partsOf
      return entry
    })

    const start = storedDay.start ?? null
    const end = storedDay.end ?? null
    // Today is booked as if it ended now until End is typed; a typed time always wins.
    const firstInput = firstInputClock(lines, midnight)
    const estimated = {
      start: isToday && start === null ? firstInput : null,
      end: isToday && end === null ? clockText(now) : null
    }
    const startTime = start !== null ? timeOnDate(date, start) : estimated.start !== null ? timeOnDate(date, estimated.start) : null
    const endTime = end !== null ? timeOnDate(date, end) : estimated.end !== null ? now : null
    // A day without both, or with End before Start, books nothing.
    const complete = startTime !== null && endTime !== null && endTime > startTime
    const entryByName = new Map(entries.map(entry => [entry.name, entry]))
    const lockedOrSuspended = awaySpells(lines, dayEnd, ['lock', 'suspend'])
    const { calls, callIntervals, callSegments } = this.#bookedCalls({ date, lines, stretches, midnight, dayEnd, storedDay, entryByName, lockedOrSuspended })
    // Idle time in a call is listening to it, so it is never proposed as left out.
    const awayFromWork = mergedIntervals([
      ...lockedOrSuspended,
      ...awaySpells(lines, dayEnd, ['idle']).flatMap(idle => workingIntervals(idle.from, idle.until, callIntervals))
    ])
    const proposedIntervals = complete ? proposedLeftOut(awayFromWork, startTime, endTime) : []
    const leftOutIntervals = storedDay.leftOut
      ? storedDay.leftOut.map(({ from, until }) => ({ from: timeOnDate(date, from), until: timeOnDate(date, until) }))
      : proposedIntervals
    // Today a stretch shows only what has happened by now; an edited one also carries what was
    // typed, so saving the list again keeps a stretch planned past now.
    const shownUntil = isToday ? now : Infinity
    const leftOut = {
      edited: Boolean(storedDay.leftOut),
      stretches: leftOutIntervals.map(({ from, until }, index) => {
        const shown = { from: Math.min(from, shownUntil), until: Math.min(until, shownUntil) }
        const seconds = (shown.until - shown.from) / 1000
        const stretch = { from: clockText(shown.from), until: clockText(shown.until), seconds, duration: durationText(seconds) }
        return storedDay.leftOut ? { ...stretch, typed: storedDay.leftOut[index] } : stretch
      })
    }
    const breakSeconds = (storedDay.breakMinutes ?? 0) * 60
    const breaks = storedDay.breakMinutes === undefined
      ? null
      : { seconds: breakSeconds, duration: durationText(breakSeconds), loggedAwayDuration: durationText(intervalsSeconds(proposedIntervals)) }
    // Today from Start to now, whatever End says; the left-out time comes off as it does for the
    // day total, proposed up to now rather than End, and Not work stays in.
    const daySoFar = isToday && startTime !== null && startTime <= now
      ? withDurations({
        spanSeconds: (now - startTime) / 1000,
        withoutBreaksSeconds: breaks === null
          ? intervalsSeconds(workingIntervals(startTime, now, storedDay.leftOut ? leftOutIntervals : proposedLeftOut(awayFromWork, startTime, now)))
          : Math.max(0, (now - startTime) / 1000 - breakSeconds)
      })
      : null
    // A breaks amount says nothing of when, so the whole of Start to End is split by focus.
    const working = complete ? workingIntervals(startTime, endTime, breaks === null ? leftOutIntervals : []) : []

    // The working time is split by focus within it only, so evening use never shifts the split.
    const secondsPerTask = new Map()
    const workingSecondsPerTask = new Map()
    const callSecondsPerTask = new Map()
    let noTaskSeconds = 0
    let focusSeconds = 0
    const listedTasks = storedDay.tasks || []
    const dayTaskIds = new Set(listedTasks.map(task => task.id))
    // An old assignment to a task the day does not hold counts as no task.
    const dayTaskOf = assignedTask => assignedTask === notWork || dayTaskIds.has(assignedTask) ? assignedTask : null
    const addFocusSeconds = (task, seconds) => {
      focusSeconds += seconds
      if (task === null) noTaskSeconds += seconds
      addSeconds(secondsPerTask, task, seconds)
    }
    const addTime = (assignedTask, interval) => {
      const task = dayTaskOf(assignedTask)
      addFocusSeconds(task, (interval.until - interval.from) / 1000)
      addSeconds(workingSecondsPerTask, task, intervalsSeconds(clipped(working, interval)))
    }
    // A call books its own length to its task, so it takes no part in the task's share.
    const addCallTime = (assignedTask, interval) => {
      const task = dayTaskOf(assignedTask)
      if (!dayTaskIds.has(task)) return addTime(assignedTask, interval)
      const seconds = (interval.until - interval.from) / 1000
      addFocusSeconds(task, seconds)
      addSeconds(callSecondsPerTask, task, seconds)
    }
    stretches.forEach((stretch, index) => {
      // Stretchly's own windows are no entry, so their time is on no task either.
      if (entryNames[index] === null) return
      const task = taskOfStretch(stretch, entryNames[index], chatTitles[index], entryByName)
      const { from, until } = stretchInterval(stretch)
      for (const outsideCalls of workingIntervals(from, until, callIntervals)) addTime(task, outsideCalls)
    })
    for (const segment of callSegments) addCallTime(segment.task, segment)

    const handSetQuartersPerTask = storedDay.handSetQuartersPerTask || {}
    const handSetQuarters = listedTasks.map(task => handSetQuartersPerTask[task.id] ?? null)
    // A task's calls are added up before rounding, and a hand-set value replaces them.
    const callQuarters = listedTasks.map(task => Math.round((callSecondsPerTask.get(task.id) || 0) / quarterHourSeconds))
    const fixedQuarters = listedTasks.map((task, index) => handSetQuarters[index] ?? callQuarters[index])
    // A hand-set task takes no share of the rest of the day.
    const shares = listedTasks.map((task, index) => handSetQuarters[index] === null ? workingSecondsPerTask.get(task.id) || 0 : 0)
    const dayTotal = complete ? dayTotalOf(working, startTime, endTime, workingSecondsPerTask.get(notWork) || 0, breakSeconds) : incompleteDayTotal()
    dayTotal.estimated = complete && (estimated.start !== null || estimated.end !== null)
    const fixedTotal = fixedQuarters.reduce((total, quarters) => total + quarters, 0)
    const restQuarters = complete ? Math.max(0, dayTotal.bookedQuarters - fixedTotal) : 0
    dayTotal.handSetAndCallsExceed = complete && fixedTotal > dayTotal.bookedQuarters
    // With no task to split it over, the rest of the day total would vanish from the tasks unnoticed.
    dayTotal.bookedToNoTask = restQuarters > 0 && shares.every(share => share === 0)
    dayTotal.noTaskHours = dayTotal.bookedToNoTask ? hoursOf(restQuarters) : 0
    const quartersPerTask = bookedQuarters(restQuarters, shares)
    const tasks = listedTasks.map((task, index) => {
      const seconds = secondsPerTask.get(task.id) || 0
      const taskHandSetQuarters = handSetQuarters[index]
      // A day that books nothing books nothing to hand-set tasks or calls either.
      const quarters = (complete ? fixedQuarters[index] : 0) + (taskHandSetQuarters === null ? quartersPerTask[index] : 0)
      return {
        id: task.id,
        description: task.description,
        seconds,
        duration: durationText(seconds),
        bookedHours: hoursOf(quarters),
        handSetHours: taskHandSetQuarters === null ? null : hoursOf(taskHandSetQuarters)
      }
    })
    const notWorkSeconds = secondsPerTask.get(notWork) || 0
    const previousDate = dateKey(timeOnDate(date, '00:00', -1))
    // The view never steps past today.
    const nextDate = isToday ? null : dateKey(timeOnDate(date, '00:00', 1))
    const usageWarning = entries.length === 0 ? `No window data ${isToday ? 'today' : 'on this day'}. ${extensionQuestion}` : null
    return { date, isToday, previousDate, nextDate, start, end, estimated, firstInput, leftOut, breaks, dayTotal, daySoFar, entries, usageWarning, calls, tasks, earlierDescriptions: earlierDescriptions(stored, date), notWorkSeconds, notWorkDuration: durationText(notWorkSeconds), noTaskSeconds, noTaskDuration: durationText(noTaskSeconds), focusSeconds, focusDuration: durationText(focusSeconds) }
  }

  // A meeting listened to is booked in full, so idle time stays in a call and only a lock
  // or suspend comes off it. A second inside two calls goes to the later one only.
  #bookedCalls ({ date, lines, stretches, midnight, dayEnd, storedDay, entryByName, lockedOrSuspended }) {
    const focusOnly = new Set(this.focusOnlyJitsiRooms().map(callIdentity))
    const editedTimesPerCall = storedDay.calls || {}
    const assignedParts = ((storedDay.assignments || {})[jitsiEntryName] || {}).parts || {}
    // A room name half typed into the address bar shows as a room for seconds, so an
    // unedited call with less working time than this is dropped.
    const minimumCallSeconds = 60
    const calls = proposedCalls(lines, stretches, { from: midnight, until: dayEnd })
      .filter(call => !focusOnly.has(call.identity))
      .map(call => {
        const { start: editedStart = null, end: editedEnd = null } = editedTimesPerCall[call.identity] || {}
        const bookedFrom = editedStart !== null ? timeOnDate(date, editedStart) : call.from
        // An end typed ahead books nothing that has not happened yet.
        const bookedUntil = Math.min(editedEnd !== null ? timeOnDate(date, editedEnd) : call.until, dayEnd)
        return {
          ...call,
          bookedFrom,
          // A hand-edited file could still invert a call, and an inverted one would book its span twice.
          bookedUntil: Math.max(bookedFrom, bookedUntil),
          edited: editedStart !== null || editedEnd !== null,
          // The call's own choice holds even when its room is too short to list in the usage list.
          // The room's choice holds under Other too, since the Calls section still offers it there.
          task: roomChoice(assignedParts, call) ?? taskOfStretch(call.window, jitsiEntryName, null, entryByName)
        }
      })
      // An edited call keeps its row so its edit can be undone.
      .filter(call => call.edited || intervalsSeconds(workingIntervals(call.bookedFrom, call.bookedUntil, lockedOrSuspended)) >= minimumCallSeconds)
    const claimed = []
    const callSegments = []
    const secondsPerCall = new Map()
    for (const call of [...calls].sort((first, second) => second.bookedFrom - first.bookedFrom)) {
      const segments = workingIntervals(call.bookedFrom, call.bookedUntil, [...claimed, ...lockedOrSuspended])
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

// Takes minutes like `45` or `90m`, hours like `1h`, decimal hours like `1.25h` or `1,5`,
// and hours with minutes like `1h30`, `1h 30m` or `1:15`. A bare number with a point or
// comma is decimal hours, as in the booked hours fields, never hours and minutes.
function parsedMinutes (typed) {
  const text = typed.trim().toLowerCase()
  const bareMinutes = /^(\d+)$/.exec(text)
  if (bareMinutes) return Number(bareMinutes[1])
  const decimalHours = /^(\d*[.,]\d+)h?$/.exec(text)
  if (decimalHours) return Math.round(Number(decimalHours[1].replace(',', '.')) * minutesPerHour)
  const clock = /^(\d+):(\d{2})$/.exec(text)
  const minutes = clock ? totalMinutes(clock[1], clock[2]) : minutesWithUnits(text)
  if (minutes === null) {
    throw new Error(`"${typed}" is not an amount of time; type it like 1h, 1.25h, 45, 1:15 or 1h30.`)
  }
  return minutes
}

// Minutes in text with units: minutes like `90m`, or hours with minutes like `1h30`,
// `1h 30m` or `1h`. Null for anything else, so each field refuses it in its own words.
function minutesWithUnits (text) {
  const minutesOnly = /^(\d+)m$/.exec(text)
  if (minutesOnly) return Number(minutesOnly[1])
  const hoursAndMinutes = /^(\d+)h(?:\s*(\d{1,2})m?)?$/.exec(text)
  return hoursAndMinutes ? totalMinutes(hoursAndMinutes[1], hoursAndMinutes[2] ?? '0') : null
}

// Null when the minutes are past 59, as `1h75` is not hours and minutes.
function totalMinutes (hours, minutes) {
  return Number(minutes) > 59 ? null : Number(hours) * minutesPerHour + Number(minutes)
}

function typedTimeOfDay (typed) {
  return typed === null || typed.trim() === '' ? null : parsedTimeOfDay(typed)
}

// Takes `8:30` and `8.30`, a bare hour like `8` or `17`, and digits only like `830`, `0830`
// or `1730`, whose last two digits are the minutes.
function parsedTimeOfDay (typed) {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(typed.trim()) ||
    /^(\d{1,2})()$/.exec(typed.trim()) ||
    /^(\d{1,2})(\d{2})$/.exec(typed.trim())
  const minutes = match && match[2] !== '' ? match[2] : '00'
  if (!match || Number(match[1]) > 23 || Number(minutes) > 59) {
    throw new Error(`"${typed}" is not a time of day; type it as hours and minutes, like 08:30, 830 or 8.`)
  }
  return `${padded(Number(match[1]))}:${minutes}`
}

// Whole quarter hours in hours typed bare like `0.5` or `1,5`, minutes like `33m`, or hours
// with minutes like `1h30`, `1h 30m` or `1h`; null for empty text or null. `1.25 h` is
// taken too, as that is how the field shows a stored value.
function typedQuarters (typed) {
  if (typed === null) return null
  const text = String(typed).trim().toLowerCase()
  if (text === '') return null
  const bareHours = /^(\d*[.,]?\d+|\d+[.,])(?:\s*h)?$/.exec(text)
  if (bareHours) return Math.round(Number(bareHours[1].replace(',', '.')) * quartersPerHour)
  const minutes = minutesWithUnits(text)
  if (minutes === null) throw new Error(`"${typed}" is not a time; type it like 1h30, 45m or 1.5.`)
  return Math.round(minutes / quarterHourMinutes)
}

// Clockify's English Detailed report columns, in its order, so its importers take the file.
const clockifyHeader = ['Project', 'Client', 'Description', 'Task', 'User', 'Group', 'Email', 'Tags', 'Billable',
  'Start Date', 'Start Time', 'End Date', 'End Time', 'Duration (h)', 'Duration (decimal)',
  'Billable Rate (USD)', 'Billable Amount (USD)', 'Date of creation']

// The tracker reads hours per day, so the clock times are plainly made up: each entry runs from midnight.
function clockifyRow ({ date, description, hours, user, email }) {
  const [year, month, day] = date.split('-')
  const clockifyDate = `${day}/${month}/${year}`
  const minutes = Math.round(hours * 60)
  const length = `${padded(Math.floor(minutes / 60))}:${padded(minutes % 60)}:00`
  return ['', '', description, '', user, '', email, '', 'No',
    clockifyDate, '00:00:00', clockifyDate, length, length, hours.toFixed(2),
    '0.00', '0.00', clockifyDate]
}

function csvField (value) {
  return `"${String(value).replaceAll('"', '""')}"`
}

function hoursOf (quarters) {
  return quarters / quartersPerHour
}

function requiredDescription (description) {
  const trimmed = description.trim()
  if (trimmed === '') throw new Error('A task needs a description.')
  return trimmed
}

function storedTask (storedDay, taskId, date) {
  const task = (storedDay.tasks || []).find(candidate => candidate.id === taskId)
  if (!task) throw new Error(`No task with ID ${taskId} on ${date}.`)
  return task
}

function setOrClear (choices, name, task) {
  if (task === null) {
    delete choices[name]
  } else {
    choices[name] = task
  }
}

const suggestedDescriptionsLimit = 15

// What the Add task field suggests, so recurring work keeps one wording; a description counts
// as used on the latest day before `date` that has it. The limit keeps one typed letter from
// filling the screen.
function earlierDescriptions (stored, date) {
  const earlierDates = Object.keys(stored.days).filter(day => day < date).sort().reverse()
  const descriptions = earlierDates.flatMap(day => (stored.days[day].tasks || []).map(task => task.description))
  return [...new Set(descriptions)].slice(0, suggestedDescriptionsLimit)
}

function storedDayOf (stored, date) {
  return stored.days[date] || (stored.days[date] = {})
}

// Gives each day of a file with one list of tasks the tasks it assigns or hand-sets, keeping
// their IDs, so assignments and hand-set hours, and so the booked hours, stay as they were.
function withTasksPerDay ({ tasks, days }) {
  const convertedDays = Object.fromEntries(Object.entries(days).map(([date, day]) => {
    const chosen = taskIdsChosenOn(day)
    const dayTasks = tasks.filter(task => chosen.has(task.id)).map(({ id, description }) => ({ id, description }))
    return [date, dayTasks.length > 0 ? { ...day, tasks: dayTasks } : day]
  }))
  // Past every ID a day points at too, so a new task never takes one an old assignment still holds.
  const usedIds = [...tasks.map(task => task.id), ...Object.values(days).flatMap(day => [...taskIdsChosenOn(day)])]
  return { lastTaskId: Math.max(0, ...usedIds), days: convertedDays }
}

// The tasks a stored day assigns an entry, chat or site part to or hand-sets hours for.
function taskIdsChosenOn (storedDay) {
  const assigned = Object.values(storedDay.assignments || {})
    .flatMap(({ task, chats = {}, parts = {} }) => [task, ...Object.values(chats), ...Object.values(parts)])
  const handSet = Object.keys(storedDay.handSetQuartersPerTask || {}).map(Number)
  return new Set([...assigned, ...handSet].filter(task => typeof task === 'number'))
}

function emptyAssignment () {
  return { task: null, chats: {}, parts: {} }
}

// An emptied map is dropped, so the file holds no empty leftovers.
function setOrClearInDay (day, mapName, name, value) {
  const values = day[mapName] || (day[mapName] = {})
  setOrClear(values, name, value)
  if (Object.keys(values).length === 0) delete day[mapName]
}

// `key` is what the windows pass to `assign` for the child; `storedKey` is what its choice is stored under.
function childWithTask ({ name, key, seconds }, choices, storedKey) {
  return { name, key, seconds, duration: durationText(seconds), task: choices[storedKey] ?? null }
}

function addSeconds (secondsPerTask, task, seconds) {
  if (task === null || seconds <= 0) return
  secondsPerTask.set(task, (secondsPerTask.get(task) || 0) + seconds)
}

function incompleteDayTotal () {
  return { incomplete: true, ...withDurations({ spanSeconds: 0, leftOutSeconds: 0, breakSeconds: 0, notWorkSeconds: 0, workSeconds: 0 }), bookedQuarters: 0, bookedHours: 0 }
}

// Adds `spanDuration` beside `spanSeconds` and so on, as the windows show them.
function withDurations (secondsByName) {
  const named = { ...secondsByName }
  for (const [name, seconds] of Object.entries(secondsByName)) named[name.replace(/Seconds$/, 'Duration')] = durationText(seconds)
  return named
}

// The working time is Start to End less the left-out stretches, the breaks amount and the
// Not work time in what remains, rounded to whole quarter hours.
function dayTotalOf (working, startTime, endTime, notWorkSeconds, breakSeconds) {
  const spanSeconds = (endTime - startTime) / 1000
  const workingSeconds = intervalsSeconds(working)
  const workSeconds = Math.max(0, workingSeconds - breakSeconds - notWorkSeconds)
  const quarters = Math.round(workSeconds / quarterHourSeconds)
  return {
    incomplete: false,
    ...withDurations({ spanSeconds, leftOutSeconds: spanSeconds - workingSeconds, breakSeconds, notWorkSeconds, workSeconds }),
    bookedQuarters: quarters,
    bookedHours: hoursOf(quarters)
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
