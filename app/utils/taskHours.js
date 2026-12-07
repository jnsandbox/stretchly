import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import {
  awayEndEvents, awayStartEvents, clockText, defaultFocusLogPath, devContainerLabelPrefix, durationText, entryName, focusStretches,
  listedEntries, otherEntryName, readFocusLogSince, sshLabelPrefix, vsCodeAppIds
} from './focusLogSummary.js'
import { lineTime, padded } from './logLines.js'

// The choice that takes an entry's time off the working day.
export const notWork = 'not-work'

const listedChatSeconds = 60
// VS Code cuts a chat's title off at about this length, so longer titles sharing it are one chat.
const chatIdentityLength = 25

function startOfToday () {
  const midnight = new Date(Date.now())
  midnight.setHours(0, 0, 0, 0)
  return midnight.getTime()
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

// Seconds per chat per VS Code entry. Time on any other tab counts toward the chat last
// focused in the same window and workspace, and toward the workspace when there was none.
function secondsPerChatPerEntry (stretches, desktopNames) {
  const chatsPerEntry = new Map()
  const lastChatPerWindow = new Map()
  for (const stretch of stretches) {
    if (!vsCodeAppIds.has(stretch.appId)) continue
    const entry = entryName(stretch, desktopNames)
    const windowKey = JSON.stringify([stretch.windowId, entry])
    const tab = vsCodeTab(stretch.title)
    if (tab !== null && isChat(tab)) lastChatPerWindow.set(windowKey, tab)
    const chatTitle = tab !== null && isChat(tab) ? tab : lastChatPerWindow.get(windowKey)
    if (chatTitle === undefined) continue
    if (!chatsPerEntry.has(entry)) chatsPerEntry.set(entry, new Map())
    const chats = chatsPerEntry.get(entry)
    const identity = chatIdentity(chatTitle)
    // The first title seen names the chat, so its name holds for the whole day.
    const chat = chats.get(identity) || { name: chatTitle, seconds: 0 }
    chat.seconds += stretch.seconds
    chats.set(identity, chat)
  }
  return chatsPerEntry
}

// The first line today with nobody away: lines while the screen is locked, idle or
// suspended are windows retitling themselves, not the user.
function firstInputTime (lines, midnight) {
  const openAway = new Set()
  for (const line of lines) {
    if (awayStartEvents[line.event]) {
      openAway.add(awayStartEvents[line.event])
      continue
    }
    if (awayEndEvents[line.event]) openAway.delete(awayEndEvents[line.event])
    if (openAway.size === 0 && lineTime(line) >= midnight) return clockText(lineTime(line))
  }
  return null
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

  // Stores the time of day the work started, typed as hours and minutes; empty text clears it.
  setStart ({ date, start }) {
    const stored = this.read()
    const day = stored.days[date] || (stored.days[date] = {})
    if (start === null || start.trim() === '') {
      delete day.start
    } else {
      day.start = clockTime(start)
    }
    this.write(stored)
  }

  // Today's entries with their chats and site parts, each with its focus seconds and the
  // task picked for it, and each task's focus seconds.
  dayResult () {
    const midnight = startOfToday()
    const date = dateKey(midnight)
    const stored = this.read()
    const storedDay = stored.days[date] || {}
    const assignments = storedDay.assignments || {}
    const { lines } = readFocusLogSince(this.focusLogPath, midnight)
    const stretches = focusStretches(lines, { from: midnight, until: Date.now() })
    const desktopNames = new Map()
    const chatsPerEntry = secondsPerChatPerEntry(stretches, desktopNames)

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

    const secondsPerTask = new Map()
    for (const entry of entries) {
      if (entry.name === otherEntryName) continue
      const children = [...(entry.chats || []), ...(entry.parts || [])]
      let entryOwnSeconds = entry.seconds
      for (const child of children) {
        entryOwnSeconds -= child.seconds
        addSeconds(secondsPerTask, child.task === null ? entry.task : child.task, child.seconds)
      }
      addSeconds(secondsPerTask, entry.task, entryOwnSeconds)
    }

    const tasks = stored.tasks
      .filter(task => !task.done || secondsPerTask.has(task.id))
      .map(task => {
        const seconds = secondsPerTask.get(task.id) || 0
        return { ...task, seconds, duration: durationText(seconds) }
      })
    const notWorkSeconds = secondsPerTask.get(notWork) || 0
    return { date, start: storedDay.start ?? null, firstInput: firstInputTime(lines, midnight), entries, tasks, notWorkSeconds, notWorkDuration: durationText(notWorkSeconds) }
  }
}

function clockTime (typed) {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(typed.trim())
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
    throw new Error(`"${typed}" is not a time of day; type it as hours and minutes, like 08:30.`)
  }
  return `${padded(Number(match[1]))}:${match[2]}`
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
