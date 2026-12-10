import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'path'
import log from 'electron-log/main.js'
import { lineTime, padded, parsedLogLine } from './logLines.js'

// VS Code reports either app ID, depending on how it was installed.
export const vsCodeAppIds = new Set(['code.desktop', 'com.microsoft.VSCode.desktop'])
const sshLabelPrefix = 'SSH: '
const devContainerLabelPrefix = 'Dev Container: '
const unattributed = '(unattributed)'
const braveAppId = 'brave-browser.desktop'
// Stretchly's own windows, by the app ID of an installed package or of the Flatpak. Time in
// a break or in the Tasks and time view is not time on any task.
const stretchlyAppIds = new Set(['stretchly.desktop', 'net.hovancik.Stretchly.desktop'])
// Durations show in whole minutes, so Tasks and time lists a chat, site part, page, entry
// under Other or rest line from a minute, each to take a task.
export const shortestListedSeconds = 60
// Sites whose pages each carry their own title, so only the site as a whole adds up.
// Each splits into parts read from the title, such as a Mattermost chat.
const braveSites = [
  {
    name: 'Mattermost',
    restName: 'other chats',
    matches: pageTitle => pageTitle.endsWith('Mattermost'),
    // `<chat> - <team> Mattermost`
    partOf: pageTitle => pageTitle.includes(' - ') ? pageTitle.slice(0, pageTitle.lastIndexOf(' - ')) : null
  },
  {
    name: 'GitLab',
    restName: 'other projects',
    // GitLab issue pages leave the site's name out of the title.
    matches: pageTitle => pageTitle.endsWith('· GitLab') || pageTitle.includes(' · Issue · ') || pageTitle.startsWith('gitlab.'),
    partOf: gitLabProject
  },
  {
    name: 'Jitsi',
    restName: 'other rooms',
    matches: pageTitle => pageTitle.includes('Jitsi Meet') || pageTitle.startsWith('jitsi.'),
    partOf: jitsiRoom
  }
]
const listedEntryCount = 15
const terminalAppId = 'org.gnome.Terminal.desktop'
// A terminal's title follows its working folder or running command, so its windows are
// told apart by window, and only one used for a while is worth a task of its own.
const shortestListedTerminalWindowSeconds = 5 * 60
const otherWindowsName = 'other windows'
// The entry gathering Brave pages too short to be entries, and its line for pages too short to list.
export const otherTabsEntryName = 'Brave · other tabs'
const shorterTabsName = 'shorter tabs'
// The line that sums every entry too short or too far down to be listed.
export const otherEntryName = 'Other'
// Also the time a Brave page outside the known sites needs to be an entry of its own.
const listedEntrySeconds = 10 * 60

const newlineByte = 0x0a
export const extensionQuestion = 'Is the focus-log extension running?'

// The extension's default log, in the user's home folder.
export const defaultFocusLogPath = join(homedir(), '.local', 'state', 'break-timer', 'focus.jsonl')

const awayStartEvents = { idle_start: 'idle', lock: 'lock', suspend: 'suspend' }
const awayEndEvents = { idle_end: 'idle', unlock: 'lock', resume: 'suspend' }
// How far before `since` the reader looks for the away events that set the state at `since`.
// A kind with no event that recent is taken as not away.
const awayLookbackMilliseconds = 7 * 24 * 60 * 60 * 1000
// The extension logs going idle this long after the last input.
const idleDelayMilliseconds = 20 * 1000

// Opens or closes the kind of away state an idle, lock or suspend line names, in the set
// of kinds open. Returns whether the line was one of those.
function applyAwayEvent (openAway, line) {
  if (awayStartEvents[line.event]) {
    openAway.add(awayStartEvents[line.event])
  } else if (awayEndEvents[line.event]) {
    openAway.delete(awayEndEvents[line.event])
  } else {
    return false
  }
  return true
}

// The spells the user was away in any of `kinds`, by default idle, locked or suspended,
// merged where they overlap or touch. An idle spell starts at the last input, before its
// idle line; a spell still open runs until `until`. Each spell's cause is the kind that began it.
export function awaySpells (lines, until, kinds = Object.values(awayStartEvents)) {
  const spells = []
  const openAway = new Set()
  let spellStart = null
  let spellCause = null
  const isAway = () => kinds.some(kind => openAway.has(kind))
  for (const line of lines) {
    const wasAway = isAway()
    if (!applyAwayEvent(openAway, line)) continue
    const time = lineTime(line)
    if (!wasAway && isAway()) {
      spellStart = line.event === 'idle_start' ? time - idleDelayMilliseconds : time
      spellCause = awayStartEvents[line.event]
    } else if (wasAway && !isAway()) {
      spells.push({ from: spellStart, until: time, cause: spellCause })
    }
  }
  if (isAway()) spells.push({ from: spellStart, until, cause: spellCause })
  return mergedIntervals(spells)
}

// Intervals that overlap or touch joined into one, in time order. A joined interval keeps
// the other fields of the earliest it joins.
export function mergedIntervals (intervals) {
  const merged = []
  for (const interval of [...intervals].sort((first, second) => first.from - second.from)) {
    const previous = merged[merged.length - 1]
    if (previous && interval.from <= previous.until) {
      previous.until = Math.max(previous.until, interval.until)
    } else {
      merged.push({ ...interval })
    }
  }
  return merged
}

// The log is never rotated, so it is read backwards, back to the last focus line before
// `since`, which says which window had focus overnight, and back to the last start or end of
// each kind of away spell before `since`, which say whether the user was away at `since`.
// Lines at or after `until` are left out, so an earlier day reads as it ended.
export function readFocusLogSince (focusLogPath, since, until = Infinity) {
  const missing = { lines: [], lastLineTime: null }
  if (!existsSync(focusLogPath)) return missing
  try {
    return readExistingFocusLogSince(focusLogPath, since, until)
  } catch (error) {
    // The break window must still open, so an unreadable log reads as a missing one.
    log.warn(`Stretchly: cannot read focus log ${focusLogPath}: ${error.message}`)
    return missing
  }
}

function readExistingFocusLogSince (focusLogPath, since, until) {
  const chunkBytes = 65536
  const file = openSync(focusLogPath, 'r')
  try {
    let position = fstatSync(file).size
    let unread = Buffer.alloc(0)
    const linesNewestFirst = []
    let lastLineTime = null
    let foundFocusBeforeSince = false
    const unresolvedAwayKinds = new Set(Object.values(awayStartEvents))
    let reachedLookback = false
    const knowsStateAtSince = () => foundFocusBeforeSince && (unresolvedAwayKinds.size === 0 || reachedLookback)
    while (!knowsStateAtSince() && position > 0) {
      const readBytes = Math.min(chunkBytes, position)
      position -= readBytes
      const chunk = Buffer.alloc(readBytes)
      readSync(file, chunk, 0, readBytes, position)
      unread = Buffer.concat([chunk, unread])
      // Until the file's start is reached, the text before the first newline may be a partial line.
      const firstCompleteLine = position > 0 ? unread.indexOf(newlineByte) + 1 : 0
      if (position > 0 && firstCompleteLine === 0) continue
      const texts = unread.subarray(firstCompleteLine).toString('utf8').split('\n')
      unread = unread.subarray(0, firstCompleteLine)
      for (let index = texts.length - 1; index >= 0; index--) {
        if (texts[index] === '') continue
        const line = parsedLogLine(texts[index], `focus log line in ${focusLogPath}`)
        if (line === null) continue
        if (lastLineTime === null) lastLineTime = lineTime(line)
        if (lineTime(line) >= until) continue
        linesNewestFirst.push(line)
        if (lineTime(line) < since) {
          if (line.event === 'focus') foundFocusBeforeSince = true
          unresolvedAwayKinds.delete(awayStartEvents[line.event] || awayEndEvents[line.event])
          reachedLookback = lineTime(line) < since - awayLookbackMilliseconds
        }
        if (knowsStateAtSince()) break
      }
    }
    return { lines: linesNewestFirst.reverse(), lastLineTime }
  } finally {
    closeSync(file)
  }
}

// The first line at or after `from` while the user is not idle, locked or suspended, as a
// time of day, or null when there is none. Lines behind a lock screen are windows
// retitling themselves, not input.
export function firstInputClock (lines, from) {
  const openAway = new Set()
  for (const line of lines) {
    applyAwayEvent(openAway, line)
    if (openAway.size === 0 && lineTime(line) >= from) return clockText(lineTime(line))
  }
  return null
}

// Returns the stretches of focus in time order, each with its window, app, title, start
// time and seconds. Lines before `from` only set the state, so a stretch that starts before
// `from` is left out whole; the last stretch runs to `until`.
export function focusStretches (lines, { from, until }) {
  const stretches = []
  const openAway = new Set()
  let focused = null
  let previousTime = null
  const addStretch = (endTime) => {
    if (previousTime === null || previousTime < from || focused === null || openAway.size > 0) return
    stretches.push({ windowId: focused.windowId, appId: focused.appId, title: focused.title, startTime: previousTime, seconds: (endTime - previousTime) / 1000 })
  }
  for (const line of lines) {
    const time = lineTime(line)
    addStretch(time)
    previousTime = time
    if (line.event === 'focus') {
      if (line.window_id === null) {
        focused = null
      } else if (focused === null || line.window_id !== focused.windowId) {
        focused = { windowId: line.window_id, appId: line.app_id, title: line.title }
      }
    } else if (line.event === 'title') {
      if (focused !== null && line.window_id === focused.windowId) focused.title = line.title
    } else {
      applyAwayEvent(openAway, line)
    }
  }
  addStretch(until)
  return stretches
}

function desktopEntryName (appId) {
  const dataHome = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  const dataDirs = (process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':')
  for (const dataDir of [dataHome, ...dataDirs]) {
    const entryPath = join(dataDir, 'applications', appId)
    if (!existsSync(entryPath)) continue
    const name = readFileSync(entryPath, 'utf8').match(/^Name=(.+)$/m)
    if (name) return name[1].trim()
  }
  return null
}

// Names an app as its desktop entry does, or by the last part of its ID when no entry is found.
function appName (appId, desktopNames) {
  if (!desktopNames.has(appId)) {
    desktopNames.set(appId, desktopEntryName(appId) || appId.replace(/\.desktop$/, '').split('.').pop())
  }
  return desktopNames.get(appId)
}

// Names the workspace a VS Code window title belongs to. The user's window.title setting
// puts the remote label and the folder first. A dev container is named by its container
// and folder, and by the folder alone while it connects or when the two names match.
function vsCodeWorkspace (title) {
  if (!title || title === 'Visual Studio Code') return unattributed
  if (title.startsWith('dev-container+')) {
    // While a container connects, the title is the raw remote authority: hex-encoded JSON naming the host folder.
    const hex = (title.match(/^dev-container\+([0-9a-f]+)/) || [null, ''])[1]
    try {
      const authority = JSON.parse(Buffer.from(hex.slice(0, hex.length - hex.length % 2), 'hex').toString('utf8'))
      if (typeof authority.hostPath !== 'string') return unattributed
      return basename(authority.hostPath)
    } catch {
      return unattributed
    }
  }
  const segments = vsCodeTitleSegments(title)
  if (segments.length === 0) return unattributed
  const folder = segments.length > 1 ? segments[1] : '(no folder)'
  if (segments[0].startsWith(devContainerLabelPrefix)) {
    // `Dev Container: perception + Claude @ orin1`: the container's name ends at ` + ` or ` @ `.
    const container = segments[0].slice(devContainerLabelPrefix.length).split(/ [+@] /)[0]
    return container === folder ? folder : `${container} / ${folder}`
  }
  if (segments[0].startsWith(sshLabelPrefix)) return `${segments[0]} / ${folder}`
  return segments[0]
}

function vsCodeTitleSegments (title) {
  return title.split(' - ').filter(segment => segment !== '')
}

// The editor tab a VS Code title ends with, after the remote label and the folder.
export function vsCodeTab (title) {
  if (!title) return null
  const segments = vsCodeTitleSegments(title)
  const isRemote = segments.length > 0 && (segments[0].startsWith(sshLabelPrefix) || segments[0].startsWith(devContainerLabelPrefix))
  const tab = segments.slice(isRemote ? 2 : 1).join(' - ').replace(/^● /, '').trim()
  return tab === '' ? null : tab
}

// A Brave window's title is its page's, with the browser's suffix and any unread count stripped.
function bravePageTitle (title) {
  return (title || '').replace(/ - Brave$/, '').replace(/^\(\d+\) /, '')
}

// The project is the last part of its path: `Ambee / autonomy-engine · GitLab`,
// `· Issue · ambee/claude_issues`, or `gitlab.example.com/ambee/autonomy-engine/-/jobs/1/raw`.
function gitLabProject (pageTitle) {
  if (pageTitle.includes(' · Issue · ')) return lastPathPart(pageTitle.split(' · Issue · ').pop(), '/')
  if (pageTitle.startsWith('gitlab.')) {
    const pathParts = pageTitle.split('/-/')[0].split('/')
    return pathParts.length >= 3 ? pathParts[pathParts.length - 1] : null
  }
  const projectPath = pageTitle.split(' · ').reverse().find(segment => segment.includes(' / '))
  return projectPath ? lastPathPart(projectPath, ' / ') : null
}

function lastPathPart (path, separator) {
  return path.split(separator).pop().trim() || null
}

// `<room> | Jitsi Meet`, or `jitsi.example.com/<room>` while the page loads.
function jitsiRoom (pageTitle) {
  if (pageTitle.includes(' | Jitsi Meet')) return pageTitle.split(' | Jitsi Meet')[0]
  if (pageTitle.startsWith('jitsi.') && pageTitle.includes('/')) return lastPathPart(pageTitle, '/')
  return null
}

// A part's key is what its choice is stored under. A part a window shows is given by its
// key and the key of the line its entry gathers unlisted parts on.

// The part of a known Brave site a window shows, such as a Mattermost chat, keyed by its
// name; null for any other window.
export function sitePart (focusedWindow) {
  const shown = braveSitePage(focusedWindow)
  return shown ? { key: shown.site.partOf(shown.pageTitle), restKey: shown.site.restName } : null
}

// The known Brave site a window shows, with its page title, or null for any other window.
function braveSitePage (focusedWindow) {
  if (focusedWindow.appId !== braveAppId) return null
  const pageTitle = bravePageTitle(focusedWindow.title)
  const site = braveSites.find(candidate => candidate.matches(pageTitle))
  return site ? { site, pageTitle } : null
}

// The page a Brave window outside the known sites shows, as a part of `Brave · other tabs`
// keyed by its title; null for any other window.
export function tabPart (focusedWindow) {
  if (focusedWindow.appId !== braveAppId || braveSitePage(focusedWindow)) return null
  return { key: bravePageTitle(focusedWindow.title), restKey: shorterTabsName }
}

// A terminal window as a part, keyed by the window so its choice holds while its title
// changes; null for any other window.
export function terminalWindowPart (focusedWindow) {
  if (focusedWindow.appId !== terminalAppId) return null
  return { key: terminalWindowKey(focusedWindow.windowId), restKey: otherWindowsName }
}

function terminalWindowKey (windowId) {
  return `window ${windowId}`
}

// Each terminal window of 5 minutes or more as a part named by the title it had longest,
// numbered when windows share one, then the rest on one line. With none that long the total
// stands alone.
function terminalWindowParts (terminalWindows, totalSeconds) {
  const listed = [...terminalWindows]
    .filter(([, terminalWindow]) => terminalWindow.seconds >= shortestListedTerminalWindowSeconds)
    .map(([windowId, { seconds, secondsPerTitle }]) => {
      let longestTitle = null
      for (const [title, titleSeconds] of secondsPerTitle) {
        if (longestTitle === null || titleSeconds > secondsPerTitle.get(longestTitle)) longestTitle = title
      }
      return { key: terminalWindowKey(windowId), title: longestTitle, seconds }
    })
  if (listed.length === 0) return []
  // In order of first focus, so the first window with a title keeps it plain.
  const windowsPerTitle = new Map()
  const parts = listed.map(({ key, title, seconds }) => {
    const sameTitleCount = (windowsPerTitle.get(title) || 0) + 1
    windowsPerTitle.set(title, sameTitleCount)
    return { name: sameTitleCount === 1 ? title : `${title} (${sameTitleCount})`, key, seconds }
  }).sort((first, second) => second.seconds - first.seconds)
  const restSeconds = totalSeconds - parts.reduce((total, part) => total + part.seconds, 0)
  if (restSeconds >= shortestListedSeconds) parts.push({ name: otherWindowsName, key: otherWindowsName, seconds: restSeconds })
  return parts
}

function braveSiteEntryName (site) {
  return `Brave · ${site.name}`
}

const jitsiSite = braveSites.find(site => site.name === 'Jitsi')
export const jitsiEntryName = braveSiteEntryName(jitsiSite)

// The Jitsi room a window shows, named as its site part, or null for any other window.
export function jitsiRoomOf (focusedWindow) {
  const shown = braveSitePage(focusedWindow)
  return shown && shown.site === jitsiSite ? jitsiSite.partOf(shown.pageTitle) : null
}

export function entryName (focusedWindow, desktopNames) {
  const { appId, title } = focusedWindow
  if (vsCodeAppIds.has(appId)) return `VS Code · ${vsCodeWorkspace(title)}`
  if (appId === braveAppId) {
    const pageTitle = bravePageTitle(title)
    const site = braveSites.find(candidate => candidate.matches(pageTitle))
    return site ? braveSiteEntryName(site) : `Brave · ${pageTitle}`
  }
  // GNOME gives no app ID to some windows, such as games run through Steam.
  if (appId.startsWith('window:')) return (title || '').trim() || appId
  return appName(appId, desktopNames)
}

// The usage entry each window's time adds up on, in the order given: the entry it names,
// `Brave · other tabs` for a Brave page outside the known sites too short to be one, or
// null for Stretchly's own windows.
export function usageEntryNames (windows) {
  const desktopNames = new Map()
  const names = windows.map(focusedWindow => stretchlyAppIds.has(focusedWindow.appId) ? null : entryName(focusedWindow, desktopNames))
  const secondsPerBravePage = new Map()
  windows.forEach((focusedWindow, index) => {
    if (tabPart(focusedWindow) !== null) addSeconds(secondsPerBravePage, names[index], focusedWindow.seconds)
  })
  return names.map((name, index) =>
    tabPart(windows[index]) !== null && secondsPerBravePage.get(name) < listedEntrySeconds ? otherTabsEntryName : name)
}

function addSeconds (secondsPerEntry, name, seconds) {
  secondsPerEntry.set(name, (secondsPerEntry.get(name) || 0) + seconds)
}

// Ranks the time per entry: one entry per app, with VS Code split by workspace, Brave
// split by site where known, and other Brave pages of 10 minutes or more on their own.
function rankedUsage (windows) {
  const secondsPerEntry = new Map()
  const secondsPerTab = new Map()
  const secondsPerSitePart = new Map(braveSites.map(site => [braveSiteEntryName(site), new Map()]))
  const terminalWindowsPerEntry = new Map()
  const names = usageEntryNames(windows)
  windows.forEach((focusedWindow, index) => {
    const name = names[index]
    if (name === null) return
    const sitePartSecondsByName = secondsPerSitePart.get(name)
    if (focusedWindow.appId === braveAppId && sitePartSecondsByName) {
      const site = braveSites.find(candidate => braveSiteEntryName(candidate) === name)
      addSeconds(sitePartSecondsByName, site.partOf(bravePageTitle(focusedWindow.title)), focusedWindow.seconds)
    } else if (name === otherTabsEntryName) {
      addSeconds(secondsPerTab, bravePageTitle(focusedWindow.title), focusedWindow.seconds)
    } else if (focusedWindow.appId === terminalAppId) {
      if (!terminalWindowsPerEntry.has(name)) terminalWindowsPerEntry.set(name, new Map())
      const terminalWindows = terminalWindowsPerEntry.get(name)
      const terminalWindow = terminalWindows.get(focusedWindow.windowId) || { seconds: 0, secondsPerTitle: new Map() }
      terminalWindow.seconds += focusedWindow.seconds
      addSeconds(terminalWindow.secondsPerTitle, focusedWindow.title || '', focusedWindow.seconds)
      terminalWindows.set(focusedWindow.windowId, terminalWindow)
    }
    addSeconds(secondsPerEntry, name, focusedWindow.seconds)
  })
  return [...secondsPerEntry].map(([name, seconds]) => {
    const site = braveSites.find(candidate => braveSiteEntryName(candidate) === name)
    const [partsOf, parts] = name === otherTabsEntryName
      ? ['other tabs', listedParts(shorterTabsName, secondsPerTab, seconds)]
      : site
        ? ['site', listedParts(site.restName, secondsPerSitePart.get(name), seconds)]
        : ['terminal', terminalWindowsPerEntry.has(name) ? terminalWindowParts(terminalWindowsPerEntry.get(name), seconds) : []]
    return parts.length > 0 ? { name, seconds, partsOf, parts } : { name, seconds }
  }).sort((first, second) => second.seconds - first.seconds)
}

// A site's or other tabs' parts of `shortestListedSeconds` or more, each keyed by its name,
// then the rest on one line. With none that long the total stands alone.
function listedParts (restName, secondsPerPart, totalSeconds) {
  const listed = [...secondsPerPart]
    .filter(([name, seconds]) => name !== null && seconds >= shortestListedSeconds)
    .map(([name, seconds]) => ({ name, key: name, seconds }))
    .sort((first, second) => second.seconds - first.seconds)
  if (listed.length === 0) return []
  const restSeconds = totalSeconds - listed.reduce((total, part) => total + part.seconds, 0)
  if (restSeconds >= shortestListedSeconds) listed.push({ name: restName, key: restName, seconds: restSeconds })
  return listed
}

// Returns the entries Tasks and time lists, in seconds: the top 15 of 10 minutes or more,
// then the rest as Other once it reaches a minute, since durations round down to whole minutes.
// Other carries the entries it sums as its children, without their parts.
export function listedEntries (windows) {
  const ranked = rankedUsage(windows)
  const listed = ranked.filter(entry => entry.seconds >= listedEntrySeconds).slice(0, listedEntryCount)
  const rest = ranked.filter(entry => !listed.includes(entry))
  const restSeconds = rest.reduce((total, entry) => total + entry.seconds, 0)
  if (restSeconds >= shortestListedSeconds) {
    listed.push({ name: otherEntryName, seconds: restSeconds, children: rest.map(({ name, seconds }) => ({ name, seconds })) })
  }
  return listed
}

export function durationText (seconds) {
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

export function clockText (epochMilliseconds) {
  const time = new Date(epochMilliseconds)
  return `${padded(time.getHours())}:${padded(time.getMinutes())}`
}

// Within a stretch of work as long as a break interval the extension always writes a
// line, so silence since the last break means it stopped, not a quiet day.
function staleWarning (lastLineTime, midnight, lastBreakEnded) {
  if (lastLineTime === null || lastLineTime < midnight) return `No window data today. ${extensionQuestion}`
  if (lastBreakEnded !== null && lastLineTime < lastBreakEnded) {
    return `No window data since ${clockText(lastLineTime)}. ${extensionQuestion}`
  }
  return null
}

// Returns a warning when the log is missing or stale, else null. lastBreakEnded is when
// the last real break since work started ended, else when work (or, without a work start,
// this run) started, or null.
export function todaysFocusWarning ({ focusLogPath = defaultFocusLogPath, midnight, lastBreakEnded }) {
  return staleWarning(readFocusLogSince(focusLogPath, midnight).lastLineTime, midnight, lastBreakEnded)
}
