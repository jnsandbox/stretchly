import { vi, expect } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'node:os'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import TaskHours, { notWork } from '../app/utils/taskHours'

vi.mock('electron-log/main.js', () => ({ default: { warn: vi.fn() } }))

process.env.TZ = 'Europe/Amsterdam'

const workspaceTitle = 'Dev Container: perception + Claude - object-detection'
const workspaceEntry = 'VS Code · perception / object-detection'

let dataFolder = null
let focusLogPath = null
let taskHoursPath = null

beforeEach(async () => {
  dataFolder = await mkdtemp(join(tmpdir(), 'stretchly-task-hours-'))
  focusLogPath = join(dataFolder, 'focus.jsonl')
  taskHoursPath = join(dataFolder, 'task-hours.json')
  // No desktop entries, so app names fall back to the app ID.
  process.env.XDG_DATA_HOME = join(dataFolder, 'data')
  process.env.XDG_DATA_DIRS = join(dataFolder, 'data-dirs')
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-20T12:00:00.000+02:00'))
})

afterEach(async () => {
  vi.useRealTimers()
  await rm(dataFolder, { recursive: true, force: true })
})

async function writeFocusLog (lines) {
  await writeFile(focusLogPath, lines.map(line => JSON.stringify(line)).join('\n') + '\n')
}

function focus (clock, windowId, appId, title) {
  return { time: `2026-10-20T${clock}.000+02:00`, event: 'focus', window_id: windowId, app_id: appId, title }
}

function retitle (clock, windowId, appId, title) {
  return { ...focus(clock, windowId, appId, title), event: 'title' }
}

function event (clock, name) {
  return { time: `2026-10-20T${clock}.000+02:00`, event: name }
}

function taskHours () {
  return new TaskHours({ filePath: taskHoursPath, focusLogPath })
}

function entryNamed (result, name) {
  return result.entries.find(entry => entry.name === name)
}

function focusSecondsPerTask (result) {
  return Object.fromEntries(result.tasks.map(task => [task.description, task.seconds]))
}

describe('the task-hours day result', () => {
  it('lists Claude chats of a minute or more under their workspace and books a chat\'s time to its own task', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - Active learning sampl…`),
      retitle('08:30:00', 1, 'code.desktop', `${workspaceTitle} - Claude Code`),
      retitle('08:40:00', 1, 'code.desktop', `${workspaceTitle} - Fix…`),
      retitle('08:50:00', 1, 'code.desktop', `${workspaceTitle} - Short lived chat`),
      focus('08:50:30', 2, 'org.gnome.Terminal.desktop', 'bash'),
      event('09:00:00', 'lock')
    ])
    const module = taskHours()
    const analysis = module.addTask({ description: 'Active learning analysis' })
    const tooling = module.addTask({ description: 'Tooling' })
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: tooling.id })
    module.assign({ date, entry: workspaceEntry, chat: 'Active learning sampl…', task: analysis.id })

    const result = module.dayResult()
    expect(date).toBe('2026-10-20')
    expect(entryNamed(result, workspaceEntry)).toMatchObject({
      seconds: 3030,
      task: tooling.id,
      chats: [
        { name: 'Active learning sampl…', seconds: 1800, task: analysis.id },
        { name: 'Claude Code', seconds: 600, task: null },
        { name: 'Fix…', seconds: 600, task: null }
      ]
    })
    expect(focusSecondsPerTask(result)).toEqual({ 'Active learning analysis': 1800, Tooling: 1230 })
  })

  it('counts a file tab toward the chat last focused in the same window, and toward the workspace before any chat', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      retitle('08:10:00', 1, 'code.desktop', `${workspaceTitle} - Active learning sampl…`),
      retitle('08:20:00', 1, 'code.desktop', `${workspaceTitle} - ● sampler.py`),
      // A second window on the same workspace has had no chat yet.
      focus('08:40:00', 2, 'code.desktop', `${workspaceTitle} - README.md`),
      event('09:00:00', 'lock')
    ])
    const module = taskHours()
    const analysis = module.addTask({ description: 'Active learning analysis' })
    const tooling = module.addTask({ description: 'Tooling' })
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: tooling.id })
    module.assign({ date, entry: workspaceEntry, chat: 'Active learning sampl…', task: analysis.id })

    const result = module.dayResult()
    expect(entryNamed(result, workspaceEntry).chats).toMatchObject([
      { name: 'Active learning sampl…', seconds: 1800, duration: '30m', task: analysis.id }
    ])
    expect(focusSecondsPerTask(result)).toEqual({ 'Active learning analysis': 1800, Tooling: 1800 })
  })

  it('counts chats whose titles share their first 25 characters as one chat', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - Active learning sampler f…`),
      retitle('08:10:00', 1, 'code.desktop', `${workspaceTitle} - Active learning sampler for drones`),
      event('08:20:00', 'lock')
    ])
    expect(entryNamed(taskHours().dayResult(), workspaceEntry).chats).toMatchObject([
      { name: 'Active learning sampler f…', seconds: 1200, duration: '20m', task: null }
    ])
  })

  it('keeps a chat\'s choice whether it was made under the cut-off or the full form of its title', async () => {
    const cutOffTitle = 'Active learning sampler f…'
    const fullTitle = 'Active learning sampler for drones'
    const logWithChat = (chatTitle) => writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - ${chatTitle}`),
      event('08:20:00', 'lock')
    ])
    const module = taskHours()
    const analysis = module.addTask({ description: 'Active learning analysis' })
    const tooling = module.addTask({ description: 'Tooling' })
    const { date } = module.dayResult()

    await logWithChat(cutOffTitle)
    module.assign({ date, entry: workspaceEntry, chat: cutOffTitle, task: analysis.id })
    await logWithChat(fullTitle)
    expect(entryNamed(module.dayResult(), workspaceEntry).chats).toMatchObject([
      { name: fullTitle, seconds: 1200, duration: '20m', task: analysis.id }
    ])

    module.assign({ date, entry: workspaceEntry, chat: fullTitle, task: tooling.id })
    await logWithChat(cutOffTitle)
    expect(entryNamed(module.dayResult(), workspaceEntry).chats).toMatchObject([
      { name: cutOffTitle, seconds: 1200, duration: '20m', task: tooling.id }
    ])
  })

  it('books a site part to its own task, the rest of the site to the site\'s task, and Not work to no task', async () => {
    const brave = (clock, title) => retitle(clock, 1, 'brave-browser.desktop', `${title} - Brave`)
    await writeFocusLog([
      focus('08:00:00', 1, 'brave-browser.desktop', 'Sprint | Jitsi Meet - Brave'),
      brave('08:30:00', 'Brainstorm | Jitsi Meet'),
      brave('08:50:00', 'Jitsi Meet'),
      focus('08:52:00', 2, 'steam.desktop', 'Game'),
      event('09:10:00', 'lock')
    ])
    const module = taskHours()
    const meetings = module.addTask({ description: 'Meetings' })
    const design = module.addTask({ description: 'Design' })
    const { date } = module.dayResult()
    module.assign({ date, entry: 'Brave · Jitsi', task: meetings.id })
    module.assign({ date, entry: 'Brave · Jitsi', part: 'Brainstorm', task: design.id })
    module.assign({ date, entry: 'steam', task: notWork })

    const result = module.dayResult()
    expect(entryNamed(result, 'Brave · Jitsi')).toMatchObject({
      task: meetings.id,
      parts: [
        { name: 'Sprint', seconds: 1800, task: null },
        { name: 'Brainstorm', seconds: 1200, task: design.id },
        { name: 'other rooms', seconds: 120, task: null }
      ]
    })
    expect(focusSecondsPerTask(result)).toEqual({ Meetings: 1920, Design: 1200 })
    expect(result.notWorkSeconds).toBe(1080)
  })

  it('lists a site part of a minute or more and books it to its own task, the shorter parts going to the rest line', async () => {
    const brave = (clock, title) => retitle(clock, 1, 'brave-browser.desktop', `${title} - Brave`)
    await writeFocusLog([
      focus('08:00:00', 1, 'brave-browser.desktop', 'Town Square - Ambee Mattermost - Brave'),
      brave('08:20:00', 'jelmer - Ambee Mattermost'),
      brave('08:23:00', 'Quick question - Ambee Mattermost'),
      brave('08:23:40', 'Off-topic - Ambee Mattermost'),
      event('08:24:20', 'lock')
    ])
    const module = taskHours()
    const meetings = module.addTask({ description: 'Meetings' })
    const design = module.addTask({ description: 'Design' })
    const { date } = module.dayResult()
    module.assign({ date, entry: 'Brave · Mattermost', task: meetings.id })
    module.assign({ date, entry: 'Brave · Mattermost', part: 'jelmer', task: design.id })

    const result = module.dayResult()
    expect(entryNamed(result, 'Brave · Mattermost')).toMatchObject({
      task: meetings.id,
      parts: [
        { name: 'Town Square', seconds: 1200, task: null },
        { name: 'jelmer', seconds: 180, duration: '3m', task: design.id },
        { name: 'other chats', seconds: 80, task: null }
      ]
    })
    expect(focusSecondsPerTask(result)).toEqual({ Meetings: 1280, Design: 180 })
  })

  it('lists the pages under Brave · other tabs from a minute and books a page to its own task, the other pages to the entry\'s', async () => {
    const brave = (clock, title) => retitle(clock, 1, 'brave-browser.desktop', `${title} - Brave`)
    await writeFocusLog([
      focus('08:00:00', 1, 'brave-browser.desktop', 'Attention is all you need - Brave'),
      brave('08:05:00', 'Vitest docs'),
      brave('08:09:00', 'Weather'),
      brave('08:09:40', 'News'),
      event('08:10:10', 'lock')
    ])
    const module = taskHours()
    const research = module.addTask({ description: 'Research' })
    const tooling = module.addTask({ description: 'Tooling' })
    const { date } = module.dayResult()
    module.assign({ date, entry: 'Brave · other tabs', task: tooling.id })
    module.assign({ date, entry: 'Brave · other tabs', part: 'Attention is all you need', task: research.id })

    const result = module.dayResult()
    expect(entryNamed(result, 'Brave · other tabs')).toMatchObject({
      seconds: 610,
      task: tooling.id,
      childrenFollow: 'other tabs',
      parts: [
        { name: 'Attention is all you need', seconds: 300, task: research.id },
        { name: 'Vitest docs', seconds: 240, task: null },
        { name: 'shorter tabs', seconds: 70, duration: '1m', task: null }
      ]
    })
    expect(focusSecondsPerTask(result)).toEqual({ Research: 300, Tooling: 310 })
  })

  it('lists terminal windows of 5 minutes or more by their longest-held title and books one to its own task, the other windows to the entry\'s', async () => {
    const terminalLines = [
      focus('08:00:00', 7, 'org.gnome.Terminal.desktop', 'jelmer@orin1: ~/notes'),
      retitle('08:04:00', 7, 'org.gnome.Terminal.desktop', 'jelmer@orin1: ~/stretchly'),
      focus('08:10:00', 8, 'org.gnome.Terminal.desktop', 'jelmer@orin1: ~/notes'),
      focus('08:13:00', 9, 'org.gnome.Terminal.desktop', 'jelmer@orin1: ~/stretchly')
    ]
    await writeFocusLog([...terminalLines, event('08:19:00', 'lock')])
    const module = taskHours()
    const tooling = module.addTask({ description: 'Tooling' })
    const design = module.addTask({ description: 'Design' })
    const { date } = module.dayResult()
    module.assign({ date, entry: 'Terminal', task: tooling.id })

    const before = entryNamed(module.dayResult(), 'Terminal')
    // Two windows with one title stay two rows, told apart by name.
    expect(before).toMatchObject({
      seconds: 1140,
      task: tooling.id,
      childrenFollow: 'terminal',
      parts: [
        { name: 'jelmer@orin1: ~/stretchly', seconds: 600, task: null },
        { name: 'jelmer@orin1: ~/stretchly (2)', seconds: 360, task: null },
        { name: 'other windows', seconds: 180, task: null }
      ]
    })
    module.assign({ date, entry: 'Terminal', part: before.parts[1].key, task: design.id })

    // The second window's longest-held title changes as it runs on; its choice stays with it.
    await writeFocusLog([
      ...terminalLines,
      retitle('08:19:00', 9, 'org.gnome.Terminal.desktop', 'jelmer@orin1: ~/thesis'),
      event('08:29:00', 'lock')
    ])
    const result = module.dayResult()
    expect(entryNamed(result, 'Terminal').parts).toMatchObject([
      { name: 'jelmer@orin1: ~/thesis', seconds: 960, task: design.id },
      { name: 'jelmer@orin1: ~/stretchly', seconds: 600, task: null },
      { name: 'other windows', seconds: 180, task: null }
    ])
    expect(focusSecondsPerTask(result)).toEqual({ Tooling: 780, Design: 960 })
  })

  it('keeps the Terminal entry a plain row while no window has 5 minutes of focus', async () => {
    await writeFocusLog([
      focus('08:00:00', 7, 'org.gnome.Terminal.desktop', 'jelmer@orin1: ~/notes'),
      focus('08:04:00', 8, 'org.gnome.Terminal.desktop', 'jelmer@orin1: ~/stretchly'),
      focus('08:08:00', 9, 'org.gnome.Terminal.desktop', 'jelmer@orin1: ~/thesis'),
      event('08:12:00', 'lock')
    ])
    const terminal = entryNamed(taskHours().dayResult(), 'Terminal')
    expect(terminal.seconds).toBe(720)
    expect(terminal.parts).toBeUndefined()
  })

  it('lists the entries under Other from a minute, each booked to its own task and otherwise to Other\'s task', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      focus('08:30:00', 2, 'org.gnome.gedit.desktop', 'notes.txt'),
      focus('08:35:00', 3, 'brave-browser.desktop', 'jelmer - Ambee Mattermost - Brave'),
      focus('08:39:00', 4, 'brave-browser.desktop', 'Some article - Brave'),
      focus('08:41:00', 5, 'stretchly.desktop', 'Time to take a break!'),
      focus('08:41:20', 6, 'org.gnome.Calculator.desktop', 'Calculator'),
      event('08:41:50', 'lock')
    ])
    const module = taskHours()
    const design = module.addTask({ description: 'Design' })
    const meetings = module.addTask({ description: 'Meetings' })
    const { date } = module.dayResult()
    module.assign({ date, entry: 'gedit', task: design.id })
    module.assign({ date, entry: 'Other', task: meetings.id })
    // Choices that play no role under Other: a part picked while the site was listed, and
    // a task picked while an entry now too short to list was listed.
    module.assign({ date, entry: 'Brave · Mattermost', part: 'jelmer', task: design.id })
    module.assign({ date, entry: 'Calculator', task: design.id })

    const result = module.dayResult()
    const other = entryNamed(result, 'Other')
    expect(other).toMatchObject({ task: meetings.id, childrenFollow: 'Other' })
    expect(other.children.map(({ name, task }) => ({ name, task }))).toEqual([
      { name: 'gedit', task: design.id },
      { name: 'Brave · Mattermost', task: null },
      { name: 'Brave · other tabs', task: null }
    ])
    expect(focusSecondsPerTask(result)).toEqual({ Design: 300, Meetings: 390 })
  })

  it('reads back the same tasks and choices from the file, written whole through a temporary file', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      retitle('08:10:00', 1, 'code.desktop', `${workspaceTitle} - Active learning sampl…`),
      event('08:30:00', 'lock')
    ])
    const writer = taskHours()
    const analysis = writer.addTask({ description: 'Active learning analysis' })
    const tooling = writer.addTask({ description: 'Tooling' })
    const { date } = writer.dayResult()
    writer.assign({ date, entry: workspaceEntry, task: tooling.id })
    writer.assign({ date, entry: workspaceEntry, chat: 'Active learning sampl…', task: analysis.id })

    expect(taskHours().dayResult()).toEqual(writer.dayResult())
    expect(taskHours().dayResult().tasks.map(task => task.description)).toEqual(['Active learning analysis', 'Tooling'])
    expect(await readdir(dataFolder)).toEqual(['focus.jsonl', 'task-hours.json'])
  })

  it('clears a chat\'s choice so the chat goes back to its workspace\'s task', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - Active learning sampl…`),
      event('08:30:00', 'lock')
    ])
    const module = taskHours()
    const analysis = module.addTask({ description: 'Active learning analysis' })
    const tooling = module.addTask({ description: 'Tooling' })
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: tooling.id })
    module.assign({ date, entry: workspaceEntry, chat: 'Active learning sampl…', task: analysis.id })
    module.assign({ date, entry: workspaceEntry, chat: 'Active learning sampl…', task: null })

    expect(focusSecondsPerTask(module.dayResult())).toEqual({ 'Active learning analysis': 0, Tooling: 1800 })
  })

  it('stores Start for a day and reads it back from the file, and clears it when emptied', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      event('08:30:00', 'lock')
    ])
    const writer = taskHours()
    const { date } = writer.dayResult()
    writer.setStart({ date, start: '8:05' })
    expect(taskHours().dayResult().start).toBe('08:05')

    writer.setStart({ date, start: '' })
    expect(taskHours().dayResult().start).toBeNull()
  })

  it('takes Start and End typed as short forms and stores them as hh:mm', async () => {
    await writeFocusLog([])
    const module = taskHours()
    const { date } = module.dayResult()
    const storedStart = (typed) => {
      module.setStart({ date, start: typed })
      return module.dayResult().start
    }
    expect(storedStart('8')).toBe('08:00')
    expect(storedStart('17')).toBe('17:00')
    expect(storedStart('830')).toBe('08:30')
    expect(storedStart('0830')).toBe('08:30')
    expect(storedStart('8:30')).toBe('08:30')
    expect(storedStart('8.30')).toBe('08:30')
    expect(storedStart(' 1730 ')).toBe('17:30')
    module.setEnd({ date, end: '1730' })
    expect(module.dayResult().end).toBe('17:30')
  })

  it('refuses short forms that are not a time of day', async () => {
    await writeFocusLog([])
    const module = taskHours()
    const { date } = module.dayResult()
    for (const typed of ['24', '860', '2400', '12345', '8:3', '8h']) {
      expect(() => module.setStart({ date, start: typed }), typed).toThrow('not a time of day')
    }
  })

  it('refuses a Start that is not a time of day and keeps the one stored', async () => {
    await writeFocusLog([])
    const module = taskHours()
    const { date } = module.dayResult()
    module.setStart({ date, start: '08:05' })
    expect(() => module.setStart({ date, start: '24:00' })).toThrow('not a time of day')
    expect(() => module.setStart({ date, start: 'eight' })).toThrow('not a time of day')
    expect(module.dayResult().start).toBe('08:05')
  })

  it('shows the log\'s first input today as a hint beside a Start that stays empty', async () => {
    await writeFocusLog([
      { time: '2026-10-19T22:00:00.000+02:00', event: 'focus', window_id: 1, app_id: 'code.desktop', title: `${workspaceTitle} - spec.md` },
      { time: '2026-10-19T23:00:00.000+02:00', event: 'lock' },
      // A window retitling itself behind the lock screen is not input.
      retitle('06:30:00', 1, 'code.desktop', `${workspaceTitle} - README.md`),
      event('07:52:00', 'unlock'),
      focus('07:53:00', 2, 'org.gnome.Terminal.desktop', 'bash')
    ])
    const result = taskHours().dayResult()
    expect(result.firstInput).toBe('07:52')
    expect(result.start).toBeNull()
  })

  it('knows a lock that began before the last focus line before midnight, so nothing behind it reads as first input', async () => {
    await writeFocusLog([
      { time: '2026-10-19T22:00:00.000+02:00', event: 'focus', window_id: 1, app_id: 'code.desktop', title: `${workspaceTitle} - spec.md` },
      { time: '2026-10-19T22:30:00.000+02:00', event: 'lock' },
      // A window taking focus behind the lock screen.
      { time: '2026-10-19T23:00:00.000+02:00', event: 'focus', window_id: 2, app_id: 'org.gnome.Terminal.desktop', title: 'bash' },
      retitle('06:30:00', 2, 'org.gnome.Terminal.desktop', 'bash - make'),
      event('07:52:00', 'unlock'),
      event('08:00:00', 'lock')
    ])
    const result = taskHours().dayResult()
    expect(result.firstInput).toBe('07:52')
    expect(entryNamed(result, 'org.gnome.Terminal')).toBeUndefined()
  })

  it('has no first-input hint on a day the log has no input yet', async () => {
    await writeFocusLog([
      { time: '2026-10-19T22:00:00.000+02:00', event: 'focus', window_id: 1, app_id: 'code.desktop', title: `${workspaceTitle} - spec.md` },
      { time: '2026-10-19T23:00:00.000+02:00', event: 'suspend' }
    ])
    expect(taskHours().dayResult().firstInput).toBeNull()
  })

  it('counts time in Stretchly\'s own windows toward no entry and no task', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      focus('08:30:00', 2, 'stretchly.desktop', 'Time to take a break!'),
      focus('08:50:00', 3, 'stretchly.desktop', 'Tasks and time'),
      focus('09:10:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      event('09:20:00', 'lock')
    ])
    const module = taskHours()
    const tooling = module.addTask({ description: 'Tooling' })
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: tooling.id })

    const result = module.dayResult()
    expect(result.entries.map(entry => entry.name)).toEqual([workspaceEntry])
    expect(focusSecondsPerTask(result)).toEqual({ Tooling: 2400 })
  })
})

function bookedHoursPerTask (result) {
  return Object.fromEntries(result.tasks.map(task => [task.description, task.bookedHours]))
}

describe('the task-hours day total and booked hours', () => {
  it('spreads the time of an entry under Other over the day\'s tasks when neither it nor Other has a task', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      focus('08:30:00', 2, 'org.gnome.gedit.desktop', 'notes.txt'),
      focus('08:35:00', 3, 'code.desktop', `${workspaceTitle} - spec.md`),
      event('09:00:00', 'lock')
    ])
    const module = taskHours()
    const design = module.addTask({ description: 'Design' })
    const tooling = module.addTask({ description: 'Tooling' })
    const { date } = module.dayResult()
    module.assign({ date, entry: 'Terminal', task: design.id })
    module.assign({ date, entry: workspaceEntry, task: tooling.id })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '09:00' })

    const result = module.dayResult()
    expect(entryNamed(result, 'Other')).toMatchObject({ task: null, children: [{ name: 'gedit', task: null }] })
    expect(focusSecondsPerTask(result)).toEqual({ Design: 1800, Tooling: 1500 })
    expect(bookedHoursPerTask(result)).toEqual({ Design: 0.5, Tooling: 0.5 })
  })

  it('books nothing and marks an earlier day incomplete until both Start and End are set', async () => {
    vi.setSystemTime(new Date('2026-10-21T12:00:00.000+02:00'))
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      event('11:00:00', 'lock')
    ])
    const module = taskHours()
    const tooling = module.addTask({ date: '2026-10-20', description: 'Tooling' })
    const date = '2026-10-20'
    module.assign({ date, entry: workspaceEntry, task: tooling.id })

    const withoutEither = module.dayResult({ date })
    expect(withoutEither.dayTotal).toMatchObject({ incomplete: true, bookedHours: 0 })
    expect(bookedHoursPerTask(withoutEither)).toEqual({ Tooling: 0 })

    module.setStart({ date, start: '08:00' })
    expect(module.dayResult({ date }).dayTotal).toMatchObject({ incomplete: true, bookedHours: 0 })

    module.setStart({ date, start: null })
    module.setEnd({ date, end: '11:00' })
    expect(module.dayResult({ date }).dayTotal).toMatchObject({ incomplete: true, bookedHours: 0 })

    module.setStart({ date, start: '08:00' })
    const complete = module.dayResult({ date })
    expect(complete).toMatchObject({ start: '08:00', end: '11:00' })
    expect(complete.dayTotal).toMatchObject({ incomplete: false, bookedHours: 3 })
    expect(bookedHoursPerTask(complete)).toEqual({ Tooling: 3 })
  })

  it('splits the working time over the tasks by focus time, in quarter hours adding up to the rounded day total', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      focus('08:50:00', 2, 'org.gnome.Terminal.desktop', 'bash'),
      focus('09:30:00', 3, 'firefox.desktop', 'Docs'),
      // Unassigned time is split over the tasks too.
      focus('10:00:00', 4, 'org.gnome.Nautilus.desktop', 'Files')
    ])
    const module = taskHours()
    const analysis = module.addTask({ description: 'Analysis' })
    const tooling = module.addTask({ description: 'Tooling' })
    const reading = module.addTask({ description: 'Reading' })
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: analysis.id })
    module.assign({ date, entry: 'Terminal', task: tooling.id })
    module.assign({ date, entry: 'firefox', task: reading.id })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '16:05' })

    const result = module.dayResult()
    // 8h05 rounds to 8h, 32 quarters, split 50:40:30 as 13.33, 10.67 and 8.
    expect(result.dayTotal).toMatchObject({ incomplete: false, workSeconds: 29100, bookedHours: 8 })
    expect(bookedHoursPerTask(result)).toEqual({ Analysis: 3.25, Tooling: 2.75, Reading: 2 })
  })

  it('rounds the day total up to the nearest quarter and never books more quarters than it', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      focus('08:40:00', 2, 'org.gnome.Terminal.desktop', 'bash'),
      focus('09:20:00', 3, 'firefox.desktop', 'Docs'),
      // No window in focus from here on: time that is split over the tasks too.
      focus('10:00:00', null, null, null)
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    for (const [entry, description] of [[workspaceEntry, 'Analysis'], ['Terminal', 'Tooling'], ['firefox', 'Reading']]) {
      module.assign({ date, entry, task: module.addTask({ description }).id })
    }
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '15:55' })

    const result = module.dayResult()
    // 7h55 rounds to 8h; three equal shares of 10.67 quarters each round to 11, which would book 8h15.
    expect(result.dayTotal.bookedHours).toBe(8)
    expect(Object.values(bookedHoursPerTask(result)).sort()).toEqual([2.5, 2.75, 2.75])
  })

  it('proposes away spells of 30 minutes or more between Start and End as left out, until the list is edited', async () => {
    vi.setSystemTime(new Date('2026-10-20T18:30:00.000+02:00'))
    await writeFocusLog([
      // Clipped at Start to 15 minutes, too short to propose.
      event('07:30:00', 'idle_start'),
      focus('07:45:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      event('08:15:00', 'idle_end'),
      // Overlapping idle and lock make one spell of 40 minutes and 20 seconds, as the
      // idle event is logged 20 seconds after the last input.
      event('10:00:00', 'idle_start'),
      event('10:05:00', 'lock'),
      event('10:25:00', 'unlock'),
      event('10:40:00', 'idle_end'),
      // Too short.
      event('11:00:00', 'idle_start'),
      event('11:20:00', 'idle_end'),
      // A lock and an idle spell that follow each other make one spell of 35 minutes.
      event('12:00:00', 'lock'),
      event('12:20:00', 'unlock'),
      event('12:20:00', 'idle_start'),
      event('12:35:00', 'idle_end'),
      // After End.
      event('17:30:00', 'suspend'),
      event('18:10:00', 'resume')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: module.addTask({ description: 'Tooling' }).id })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '17:00' })

    const proposed = module.dayResult()
    expect(proposed.leftOut).toEqual({
      edited: false,
      stretches: [
        { from: '09:59', until: '10:40', seconds: 2420, duration: '40m' },
        { from: '12:00', until: '12:35', seconds: 2100, duration: '35m' }
      ]
    })
    // 9h less 1h15m20s.
    expect(proposed.dayTotal).toMatchObject({ leftOutSeconds: 4520, workSeconds: 27880, bookedHours: 7.75 })

    module.setLeftOut({ date, stretches: [{ from: '12:00', until: '13:00' }, { from: '12:30', until: '13:15' }] })
    const edited = taskHours().dayResult()
    expect(edited.leftOut).toEqual({
      edited: true,
      stretches: [
        { from: '12:00', until: '13:00', seconds: 3600, duration: '1h 0m', typed: { from: '12:00', until: '13:00' } },
        { from: '12:30', until: '13:15', seconds: 2700, duration: '45m', typed: { from: '12:30', until: '13:15' } }
      ]
    })
    // Overlapping stretches leave out their overlap once: 9h less 12:00 to 13:15.
    expect(edited.dayTotal).toMatchObject({ leftOutSeconds: 4500, workSeconds: 27900, bookedHours: 7.75 })

    module.setLeftOut({ date, stretches: [] })
    expect(module.dayResult().leftOut).toEqual({ edited: true, stretches: [] })
    expect(module.dayResult().dayTotal.bookedHours).toBe(9)

    module.setLeftOut({ date, stretches: null })
    expect(module.dayResult().leftOut).toEqual(proposed.leftOut)
  })

  it('takes Not work time between Start and End off the working time, once even inside a left-out stretch', async () => {
    const personalChat = 'Personal chat about holidays'
    await writeFocusLog([
      // Before Start, so it takes nothing off.
      focus('07:00:00', 1, 'steam.desktop', 'Game'),
      focus('08:00:00', 2, 'code.desktop', `${workspaceTitle} - spec.md`),
      focus('10:00:00', 1, 'steam.desktop', 'Game'),
      focus('10:45:00', 2, 'code.desktop', `${workspaceTitle} - ${personalChat}`),
      event('11:00:00', 'lock')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: module.addTask({ description: 'Tooling' }).id })
    module.assign({ date, entry: workspaceEntry, chat: personalChat, task: notWork })
    module.assign({ date, entry: 'steam', task: notWork })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '12:00' })

    const proposed = module.dayResult()
    expect(proposed.notWorkSeconds).toBe(7200)
    // 4h less the hour locked and the hour of Not work after Start.
    expect(proposed.dayTotal).toMatchObject({ leftOutSeconds: 3600, notWorkSeconds: 3600, workSeconds: 7200, bookedHours: 2 })
    expect(bookedHoursPerTask(proposed)).toEqual({ Tooling: 2 })

    module.setLeftOut({ date, stretches: [{ from: '10:00', until: '10:30' }, { from: '11:00', until: '12:00' }] })
    // Half an hour of the game is left out already, so only the rest counts as Not work.
    expect(module.dayResult().dayTotal).toMatchObject({ leftOutSeconds: 5400, notWorkSeconds: 1800, workSeconds: 7200, bookedHours: 2 })
  })

  it('takes a typed breaks amount off the working time in place of the left-out stretches, until it is cleared', async () => {
    vi.setSystemTime(new Date('2026-10-20T18:30:00.000+02:00'))
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      event('12:00:00', 'lock'),
      event('12:40:00', 'unlock'),
      focus('15:00:00', 2, 'steam.desktop', 'Game'),
      focus('15:30:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`)
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: module.addTask({ description: 'Tooling' }).id })
    module.assign({ date, entry: 'steam', task: notWork })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '17:00' })
    const proposed = module.dayResult()
    expect(proposed.breaks).toBeNull()

    module.setBreaks({ date, breaks: '1h' })
    const withBreaks = taskHours().dayResult()
    expect(withBreaks.breaks).toEqual({ seconds: 3600, duration: '1h 0m', loggedAwayDuration: '40m' })
    // 9h less the hour of breaks and the half hour of Not work; the 40 minutes locked count as work.
    expect(withBreaks.dayTotal).toMatchObject({ leftOutSeconds: 0, breakSeconds: 3600, notWorkSeconds: 1800, workSeconds: 27000, bookedHours: 7.5 })
    expect(bookedHoursPerTask(withBreaks)).toEqual({ Tooling: 7.5 })

    module.setLeftOut({ date, stretches: [{ from: '12:00', until: '13:00' }] })
    expect(module.dayResult().dayTotal).toMatchObject({ leftOutSeconds: 0, workSeconds: 27000 })

    module.setBreaks({ date, breaks: '' })
    const cleared = module.dayResult()
    expect(cleared.breaks).toBeNull()
    expect(cleared.leftOut.stretches).toEqual([{ from: '12:00', until: '13:00', seconds: 3600, duration: '1h 0m', typed: { from: '12:00', until: '13:00' } }])
    expect(cleared.dayTotal).toMatchObject({ leftOutSeconds: 3600, breakSeconds: 0, workSeconds: 27000 })
  })

  it('reads a breaks amount as minutes, whole or decimal hours, or hours and minutes, and refuses anything else', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`)])
    const module = taskHours()
    const { date } = module.dayResult()
    for (const [typed, seconds] of [['45', 2700], ['90m', 5400], ['1h', 3600], ['1h30', 5400], ['1h 30m', 5400], ['1:15', 4500], [' 2H ', 7200], ['1.25h', 4500], ['1,5h', 5400], ['1.25', 4500], ['0.75', 2700], ['.5h', 1800]]) {
      module.setBreaks({ date, breaks: typed })
      expect(module.dayResult().breaks.seconds, typed).toBe(seconds)
    }
    for (const typed of ['an hour', '1:5', '-30', '1h75', '1.5m', '1.2.5']) {
      expect(() => module.setBreaks({ date, breaks: typed }), typed).toThrow('not an amount of time')
    }
  })

  it('proposes an idle spell that reaches 30 minutes only with the 20 seconds before its idle event', async () => {
    vi.setSystemTime(new Date('2026-10-20T18:30:00.000+02:00'))
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      event('10:30:00', 'idle_start'),
      event('10:59:50', 'idle_end')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '17:00' })

    expect(module.dayResult().leftOut.stretches).toEqual([{ from: '10:29', until: '10:59', seconds: 1810, duration: '30m' }])
  })

  it('keeps a hand-set task at its typed hours, rounded to a quarter, and splits the rest of the day total over the others', async () => {
    vi.setSystemTime(new Date('2026-10-20T14:00:00.000+02:00'))
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      focus('10:00:00', 2, 'org.gnome.Terminal.desktop', 'bash'),
      focus('12:00:00', 3, 'firefox.desktop', 'Docs')
    ])
    const module = taskHours()
    const analysis = module.addTask({ description: 'Analysis' })
    const tooling = module.addTask({ description: 'Tooling' })
    const reading = module.addTask({ description: 'Reading' })
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: analysis.id })
    module.assign({ date, entry: 'Terminal', task: tooling.id })
    module.assign({ date, entry: 'firefox', task: reading.id })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '14:00' })
    expect(bookedHoursPerTask(module.dayResult())).toEqual({ Analysis: 2, Tooling: 2, Reading: 2 })

    module.setBookedHours({ date, task: analysis.id, hours: '3.1' })
    const handSet = taskHours().dayResult()
    // 3h stays for Tooling and Reading, split by their equal focus.
    expect(bookedHoursPerTask(handSet)).toEqual({ Analysis: 3, Tooling: 1.5, Reading: 1.5 })
    expect(handSet.tasks.map(task => task.handSetHours)).toEqual([3, null, null])
    expect(handSet.dayTotal).toMatchObject({ bookedHours: 6, handSetAndCallsExceed: false })
  })

  it('returns a task to its share of the day total once its hand-set hours are cleared', async () => {
    vi.setSystemTime(new Date('2026-10-20T14:00:00.000+02:00'))
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      focus('11:00:00', 2, 'org.gnome.Terminal.desktop', 'bash')
    ])
    const module = taskHours()
    const analysis = module.addTask({ description: 'Analysis' })
    const tooling = module.addTask({ description: 'Tooling' })
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: analysis.id })
    module.assign({ date, entry: 'Terminal', task: tooling.id })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '14:00' })
    module.setBookedHours({ date, task: analysis.id, hours: 1 })
    expect(bookedHoursPerTask(module.dayResult())).toEqual({ Analysis: 1, Tooling: 5 })

    module.setBookedHours({ date, task: analysis.id, hours: '' })
    const cleared = taskHours().dayResult()
    expect(bookedHoursPerTask(cleared)).toEqual({ Analysis: 3, Tooling: 3 })
    expect(cleared.tasks.map(task => task.handSetHours)).toEqual([null, null])
  })

  it('books nothing to the other tasks and warns when hand-set hours exceed the day total', async () => {
    vi.setSystemTime(new Date('2026-10-20T14:00:00.000+02:00'))
    await writeFocusLog([
      focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      focus('10:00:00', 2, 'org.gnome.Terminal.desktop', 'bash'),
      focus('12:00:00', 3, 'firefox.desktop', 'Docs')
    ])
    const module = taskHours()
    const analysis = module.addTask({ description: 'Analysis' })
    const tooling = module.addTask({ description: 'Tooling' })
    const reading = module.addTask({ description: 'Reading' })
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: analysis.id })
    module.assign({ date, entry: 'Terminal', task: tooling.id })
    module.assign({ date, entry: 'firefox', task: reading.id })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '14:00' })
    module.setBookedHours({ date, task: analysis.id, hours: '4' })
    module.setBookedHours({ date, task: tooling.id, hours: '2,5' })

    const exceeding = module.dayResult()
    expect(bookedHoursPerTask(exceeding)).toEqual({ Analysis: 4, Tooling: 2.5, Reading: 0 })
    expect(exceeding.dayTotal).toMatchObject({ bookedHours: 6, handSetAndCallsExceed: true, noTaskHours: 0 })
  })

  it('takes booked hours as minutes, hours with minutes or bare hours, kept as the nearest quarter hour', async () => {
    await writeFocusLog([])
    const module = taskHours()
    const tooling = module.addTask({ description: 'Tooling' })
    const { date } = module.dayResult()
    const handSetAfterTyping = (typed) => {
      module.setBookedHours({ date, task: tooling.id, hours: typed })
      return taskHours().dayResult().tasks[0].handSetHours
    }
    expect(handSetAfterTyping('33m')).toBe(0.5)
    expect(handSetAfterTyping('1h30')).toBe(1.5)
    expect(handSetAfterTyping('1h 30m')).toBe(1.5)
    expect(handSetAfterTyping('1h')).toBe(1)
    expect(handSetAfterTyping('0.5')).toBe(0.5)
    expect(handSetAfterTyping('1,5')).toBe(1.5)
    expect(handSetAfterTyping('2')).toBe(2)
    expect(handSetAfterTyping('90m')).toBe(1.5)
    expect(handSetAfterTyping('1.5h')).toBe(1.5)
    // The form the field shows a stored value in.
    expect(handSetAfterTyping('1.25 h')).toBe(1.25)
  })

  it('refuses booked hours that are not a time and keeps the ones stored', async () => {
    await writeFocusLog([])
    const module = taskHours()
    const tooling = module.addTask({ description: 'Tooling' })
    const { date } = module.dayResult()
    module.setBookedHours({ date, task: tooling.id, hours: '2' })
    for (const typed of ['two', '-1', '1h75', '1:30', '30 minutes']) {
      expect(() => module.setBookedHours({ date, task: tooling.id, hours: typed }))
        .toThrow(`"${typed}" is not a time; type it like 1h30, 45m or 1.5.`)
    }
    expect(module.dayResult().tasks[0].handSetHours).toBe(2)
  })

  it('marks a day whose working time no assigned task had focus in as booked to no task', async () => {
    await writeFocusLog([
      // The assigned task had focus only before Start.
      focus('07:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`),
      focus('08:00:00', 2, 'org.gnome.Terminal.desktop', 'bash')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.assign({ date, entry: workspaceEntry, task: module.addTask({ description: 'Tooling' }).id })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '12:00' })
    const unbooked = module.dayResult()
    expect(unbooked.dayTotal).toMatchObject({ bookedHours: 4, noTaskHours: 4 })
    expect(bookedHoursPerTask(unbooked)).toEqual({ Tooling: 0 })

    module.assign({ date, entry: 'Terminal', task: unbooked.tasks[0].id })
    expect(module.dayResult().dayTotal).toMatchObject({ bookedHours: 4, noTaskHours: 0 })
  })

  it('gives the hours of the day booked to no task, less calls and typed hours', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'brave-browser.desktop', 'Standup | Jitsi Meet - Brave'),
      focus('08:30:00', 2, 'org.gnome.Terminal.desktop', 'bash')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.assign({ date, entry: 'Brave · Jitsi', task: module.addTask({ description: 'Meetings' }).id })
    const tooling = module.addTask({ description: 'Tooling' })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '12:00' })
    // The half-hour call books its own length, and the rest has no task with focus outside calls.
    expect(module.dayResult().dayTotal).toMatchObject({ bookedHours: 4, noTaskHours: 3.5 })

    module.setBookedHours({ date, task: tooling.id, hours: '2.5' })
    expect(module.dayResult().dayTotal).toMatchObject({ noTaskHours: 1 })

    module.setBookedHours({ date, task: tooling.id, hours: '' })
    module.assign({ date, entry: 'Terminal', task: tooling.id })
    expect(module.dayResult().dayTotal).toMatchObject({ noTaskHours: 0 })
  })
})

describe('the hours booked so far today', () => {
  it('takes an empty End today as now, says so, and cuts a left-out stretch still running at now', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      event('11:00:00', 'lock')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.assign({ date, entry: 'Terminal', task: module.addTask({ description: 'Tooling' }).id })
    module.setStart({ date, start: '08:00' })

    const result = module.dayResult()
    expect(result).toMatchObject({ start: '08:00', end: null, estimated: { start: null, end: '12:00' } })
    expect(result.leftOut.stretches).toMatchObject([{ from: '11:00', until: '12:00' }])
    expect(result.dayTotal).toMatchObject({ incomplete: false, estimated: true, spanSeconds: 14400, workSeconds: 10800, bookedHours: 3 })
    expect(bookedHoursPerTask(result)).toEqual({ Tooling: 3 })
  })

  it('shows an edited left-out stretch running past now cut at now, keeping what was typed', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()
    const { date } = module.dayResult()
    module.setStart({ date, start: '08:00' })
    module.setLeftOut({ date, stretches: [{ from: '09:00', until: '09:30' }, { from: '11:30', until: '13:00' }] })

    const result = module.dayResult()
    expect(result.leftOut.stretches).toEqual([
      { from: '09:00', until: '09:30', seconds: 1800, duration: '30m', typed: { from: '09:00', until: '09:30' } },
      { from: '11:30', until: '12:00', seconds: 1800, duration: '30m', typed: { from: '11:30', until: '13:00' } }
    ])
    expect(result.dayTotal).toMatchObject({ spanSeconds: 14400, leftOutSeconds: 3600, workSeconds: 10800 })
  })

  it('takes an empty Start today as the log\'s first input and says so, while a typed Start or End wins', async () => {
    await writeFocusLog([
      event('07:52:00', 'unlock'),
      focus('07:52:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      event('11:22:00', 'lock')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.assign({ date, entry: 'Terminal', task: module.addTask({ description: 'Tooling' }).id })

    const estimated = module.dayResult()
    expect(estimated).toMatchObject({ start: null, end: null, estimated: { start: '07:52', end: '12:00' } })
    expect(estimated.dayTotal).toMatchObject({ incomplete: false, estimated: true, spanSeconds: 14880, workSeconds: 12600, bookedHours: 3.5 })

    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '11:00' })
    const typed = module.dayResult()
    expect(typed).toMatchObject({ start: '08:00', end: '11:00', estimated: { start: null, end: null } })
    expect(typed.dayTotal).toMatchObject({ incomplete: false, estimated: false, bookedHours: 3 })
  })

  it('leaves today incomplete with no Start and no first input', async () => {
    await writeFocusLog([
      { time: '2026-10-19T22:00:00.000+02:00', event: 'focus', window_id: 1, app_id: 'code.desktop', title: `${workspaceTitle} - spec.md` },
      { time: '2026-10-19T23:00:00.000+02:00', event: 'suspend' }
    ])
    const result = taskHours().dayResult()
    expect(result.estimated).toEqual({ start: null, end: '12:00' })
    expect(result.dayTotal).toMatchObject({ incomplete: true, estimated: false, bookedHours: 0 })
  })
})

describe('the day so far', () => {
  it('runs from Start to now, and less the left-out stretches or the breaks amount, keeping Not work in', async () => {
    await writeFocusLog([
      event('06:01:00', 'unlock'),
      focus('06:01:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      event('09:00:00', 'lock'),
      event('09:45:00', 'unlock'),
      focus('09:45:00', 2, 'steam.desktop', 'Game'),
      focus('10:45:00', 1, 'org.gnome.Terminal.desktop', 'bash')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.assign({ date, entry: 'steam', task: notWork })

    // Start estimated as the first input; the 45 minutes locked are left out.
    expect(module.dayResult().daySoFar).toEqual({
      spanSeconds: 21540, spanDuration: '5h 59m', withoutBreaksSeconds: 18840, withoutBreaksDuration: '5h 14m'
    })

    module.setStart({ date, start: '06:00' })
    expect(module.dayResult().daySoFar).toMatchObject({ spanSeconds: 21600, withoutBreaksSeconds: 18900 })

    module.setLeftOut({ date, stretches: [{ from: '09:00', until: '10:00' }] })
    expect(module.dayResult().daySoFar).toMatchObject({ spanSeconds: 21600, withoutBreaksSeconds: 18000 })

    module.setBreaks({ date, breaks: '1.5h' })
    expect(module.dayResult().daySoFar).toMatchObject({ spanSeconds: 21600, withoutBreaksSeconds: 16200 })
  })

  it('takes off away time after a typed End that is earlier than now', async () => {
    await writeFocusLog([
      focus('06:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      event('10:30:00', 'lock'),
      event('11:30:00', 'unlock')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.setStart({ date, start: '06:00' })
    module.setEnd({ date, end: '10:00' })

    expect(module.dayResult().daySoFar).toMatchObject({ spanSeconds: 21600, withoutBreaksSeconds: 18000 })
  })

  it('is unknown today with no Start and no first input', async () => {
    await writeFocusLog([
      { time: '2026-10-19T22:00:00.000+02:00', event: 'focus', window_id: 1, app_id: 'code.desktop', title: `${workspaceTitle} - spec.md` },
      { time: '2026-10-19T23:00:00.000+02:00', event: 'suspend' }
    ])
    expect(taskHours().dayResult().daySoFar).toBeNull()
  })
})

describe('the focus time on no task', () => {
  it('sums the focus of entries and the Other line with no task, leaving out Not work and Stretchly\'s own windows', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      focus('09:00:00', 2, 'firefox.desktop', 'Docs'),
      focus('09:30:00', 3, 'steam.desktop', 'Game'),
      focus('09:45:00', 4, 'stretchly.desktop', 'Time to take a break!'),
      // Too short to list, so it sums into the Other line.
      focus('09:55:00', 5, 'org.gnome.Nautilus.desktop', 'Files'),
      event('10:00:00', 'lock')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.assign({ date, entry: 'Terminal', task: module.addTask({ description: 'Tooling' }).id })
    module.assign({ date, entry: 'steam', task: notWork })

    const result = module.dayResult()
    // Firefox's 30 minutes and Files' 5.
    expect(result).toMatchObject({ noTaskSeconds: 2100, noTaskDuration: '35m' })
  })

  it('counts an entry assigned to a task missing from the day\'s tasks as on no task, spread over the day\'s tasks', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      focus('09:00:00', 2, 'firefox.desktop', 'Docs'),
      event('10:00:00', 'lock')
    ])
    await writeFile(taskHoursPath, JSON.stringify({
      lastTaskId: 9,
      days: {
        '2026-10-20': {
          start: '08:00',
          end: '10:00',
          tasks: [{ id: 1, description: 'Report' }],
          assignments: {
            firefox: { task: 1, chats: {}, parts: {} },
            // An old assignment to a task this day does not hold.
            Terminal: { task: 9, chats: {}, parts: {} }
          }
        }
      }
    }))

    const result = taskHours().dayResult()
    expect(result).toMatchObject({ noTaskSeconds: 3600, noTaskDuration: '1h 0m' })
    expect(result.tasks).toMatchObject([{ id: 1, seconds: 3600, bookedHours: 2 }])
  })
})

describe('the day\'s focus time in all', () => {
  it('sums the focus on tasks, on Not work and on no task, leaving out Stretchly\'s own windows', async () => {
    await writeFocusLog([
      focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'),
      focus('09:00:00', 2, 'firefox.desktop', 'Docs'),
      focus('09:30:00', 3, 'steam.desktop', 'Game'),
      focus('09:45:00', 4, 'stretchly.desktop', 'Time to take a break!'),
      event('10:00:00', 'lock')
    ])
    const module = taskHours()
    const { date } = module.dayResult()
    module.assign({ date, entry: 'Terminal', task: module.addTask({ description: 'Tooling' }).id })
    module.assign({ date, entry: 'steam', task: notWork })

    // Terminal's hour, firefox's 30 minutes and steam's 15.
    expect(module.dayResult()).toMatchObject({ focusSeconds: 6300, focusDuration: '1h 45m' })
  })
})

describe('the task-hours calls', () => {
  const jitsiEntry = 'Brave · Jitsi'
  const jitsi = (clock, windowId, room, line = focus) => line(clock, windowId, 'brave-browser.desktop', `${room} | Jitsi Meet - Brave`)
  const vsCode = (clock) => focus(clock, 2, 'code.desktop', `${workspaceTitle} - spec.md`)
  const callDay = (room) => writeFocusLog([
    jitsi('09:00:00', 1, room),
    vsCode('09:10:00'),
    // The call's tab retitling itself behind another window.
    jitsi('09:40:00', 1, room, retitle),
    jitsi('09:50:00', 1, room),
    vsCode('10:00:00'),
    event('10:30:00', 'lock')
  ])
  const taskHoursWithFocusOnly = (rooms) => new TaskHours({ filePath: taskHoursPath, focusOnlyJitsiRooms: () => rooms, focusLogPath })

  function assignMeetingsAndTooling (module) {
    const { date } = module.dayResult()
    const meetings = module.addTask({ description: 'Meetings' })
    module.assign({ date, entry: jitsiEntry, task: meetings.id })
    module.assign({ date, entry: workspaceEntry, task: module.addTask({ description: 'Tooling' }).id })
    return { date, meetings }
  }

  it('books a call in full, from the first to the last time its room shows, and counts other focus during it for nothing', async () => {
    await callDay('Brainstorm')
    const module = taskHoursWithFocusOnly(['Sprint'])
    const { date, meetings } = assignMeetingsAndTooling(module)
    module.setStart({ date, start: '09:00' })
    module.setEnd({ date, end: '10:30' })

    const result = module.dayResult()
    expect(result.calls).toEqual([{
      name: 'Brainstorm',
      entry: jitsiEntry,
      start: '09:00',
      end: '10:00',
      proposed: { start: '09:00', end: '10:00' },
      edited: false,
      seconds: 3600,
      duration: '1h 0m',
      task: meetings.id
    }])
    expect(focusSecondsPerTask(result)).toEqual({ Meetings: 3600, Tooling: 1800 })
    expect(bookedHoursPerTask(result)).toEqual({ Meetings: 1, Tooling: 0.5 })
  })

  it('counts a call in a focus-only room by focus like any other window, and leaves it off the calls', async () => {
    await callDay('Sprint')
    const module = taskHoursWithFocusOnly(['Sprint'])
    assignMeetingsAndTooling(module)

    const result = module.dayResult()
    expect(result.calls).toEqual([])
    expect(focusSecondsPerTask(result)).toEqual({ Meetings: 1200, Tooling: 4200 })
  })

  it('counts a room added to the focus-only rooms by focus, whatever the case it is typed in', async () => {
    await callDay('Brainstorm')
    const module = taskHoursWithFocusOnly(['Sprint', 'brainstorm'])
    assignMeetingsAndTooling(module)

    expect(focusSecondsPerTask(module.dayResult())).toEqual({ Meetings: 1200, Tooling: 4200 })
  })

  it('books a call to the task picked for its room whatever the case the room was picked in', async () => {
    await writeFocusLog([
      // The room's lowercase address while its page loads, then its title.
      jitsi('09:00:00', 1, 'brainstorm', (clock, windowId, appId) => focus(clock, windowId, appId, 'jitsi.example.com/brainstorm - Brave')),
      jitsi('09:01:00', 1, 'Brainstorm', retitle),
      vsCode('10:00:00'),
      event('10:30:00', 'lock')
    ])
    const module = taskHoursWithFocusOnly([])
    const { date } = assignMeetingsAndTooling(module)
    const design = module.addTask({ description: 'Design' })
    module.assign({ date, entry: jitsiEntry, part: 'brainstorm', task: design.id })

    expect(module.dayResult().calls).toMatchObject([{ name: 'Brainstorm', task: design.id }])
  })

  it('stores edited call times for the day and books the call by them, until the edit is cleared', async () => {
    await callDay('Brainstorm')
    const writer = taskHoursWithFocusOnly([])
    const { date } = assignMeetingsAndTooling(writer)
    writer.setCallTimes({ date, call: 'Brainstorm', start: '09:15', end: null })

    const edited = taskHoursWithFocusOnly([]).dayResult()
    expect(edited.calls).toMatchObject([{ start: '09:15', end: '10:00', proposed: { start: '09:00', end: '10:00' }, edited: true, seconds: 2700 }])
    // Before the call starts, the focus on the call's room and on VS Code count as focus.
    expect(focusSecondsPerTask(edited)).toEqual({ Meetings: 3300, Tooling: 2100 })

    writer.setCallTimes({ date, call: 'Brainstorm', start: '09:15', end: '9:45' })
    expect(writer.dayResult().calls).toMatchObject([{ start: '09:15', end: '09:45', seconds: 1800 }])
    expect(() => writer.setCallTimes({ date, call: 'Brainstorm', start: '09:45', end: '09:15' })).toThrow('end after it starts')
    // Against the proposed time of the side left alone too.
    expect(() => writer.setCallTimes({ date, call: 'Brainstorm', start: '10:30', end: null })).toThrow('end after it starts')
    expect(() => writer.setCallTimes({ date, call: 'Brainstorm', start: null, end: '08:30' })).toThrow('end after it starts')

    writer.setCallTimes({ date, call: 'Brainstorm', start: null, end: null })
    expect(writer.dayResult().calls).toMatchObject([{ start: '09:00', end: '10:00', edited: false, seconds: 3600 }])
  })

  it('books a second inside two calls to the later call only, counts idle time in a call, and keeps a call\'s own task when its room is too short to list', async () => {
    await writeFocusLog([
      jitsi('09:00:00', 1, 'Brainstorm'),
      vsCode('09:10:00'),
      // Listening, idle from 09:19:40.
      event('09:20:00', 'idle_start'),
      event('09:30:00', 'idle_end'),
      // A second call in a tab that never has focus, overlapping the first from 09:45.
      jitsi('09:45:00', 3, 'Ai', retitle),
      jitsi('09:50:00', 1, 'Brainstorm'),
      vsCode('10:00:00'),
      jitsi('10:10:00', 3, 'Ai', retitle),
      event('10:30:00', 'lock')
    ])
    const module = taskHoursWithFocusOnly([])
    const { date } = assignMeetingsAndTooling(module)
    module.assign({ date, entry: jitsiEntry, part: 'Ai', task: module.addTask({ description: 'Design' }).id })

    const result = module.dayResult()
    expect(result.calls).toMatchObject([
      { name: 'Brainstorm', start: '09:00', end: '10:00', seconds: 2700 },
      { name: 'Ai', start: '09:45', end: '10:10', seconds: 1500 }
    ])
    expect(focusSecondsPerTask(result)).toEqual({ Meetings: 2700, Tooling: 1200, Design: 1500 })
  })

  it('takes a lock off a call but not idle time, and proposes no idle spell inside a call as left out', async () => {
    await writeFocusLog([
      jitsi('09:00:00', 1, 'Brainstorm'),
      // Listening for 40 minutes from 09:04:40.
      event('09:05:00', 'idle_start'),
      event('09:45:00', 'idle_end'),
      event('09:50:00', 'lock'),
      event('09:55:00', 'unlock'),
      jitsi('10:00:00', 1, 'Brainstorm', retitle),
      vsCode('10:00:00'),
      // Away for 40 minutes outside the call, from 10:29:40.
      event('10:30:00', 'idle_start'),
      event('11:10:00', 'idle_end'),
      event('11:30:00', 'lock')
    ])
    const module = taskHoursWithFocusOnly([])
    const { date } = assignMeetingsAndTooling(module)
    module.setStart({ date, start: '09:00' })
    module.setEnd({ date, end: '11:30' })

    const result = module.dayResult()
    expect(result.calls).toMatchObject([{ start: '09:00', end: '10:00', seconds: 3300 }])
    expect(result.leftOut.stretches).toMatchObject([{ from: '10:29', until: '11:10', seconds: 2420 }])
    expect(focusSecondsPerTask(result)).toEqual({ Meetings: 3300, Tooling: 3000 })
  })

  const address = (room, line) => (clock, windowId, appId) => line(clock, windowId, appId, `jitsi.example.com/${room} - Brave`)
  // The room name half typed shows for 40 seconds before the whole name.
  const halfTypedRoomDay = () => writeFocusLog([
    jitsi('09:00:00', 1, 'brai', address('brai', focus)),
    jitsi('09:00:40', 1, 'brainstorm', address('brainstorm', retitle)),
    jitsi('09:01:00', 1, 'Brainstorm', retitle),
    vsCode('10:00:00'),
    event('10:30:00', 'lock')
  ])

  it('proposes no call shorter than a minute, so a room name half typed into the address bar books nothing', async () => {
    await halfTypedRoomDay()
    const module = taskHoursWithFocusOnly([])
    const { date } = assignMeetingsAndTooling(module)
    module.setStart({ date, start: '09:00' })
    module.setEnd({ date, end: '10:30' })

    const result = module.dayResult()
    expect(result.calls).toMatchObject([{ name: 'Brainstorm', start: '09:00', end: '10:00', seconds: 3560 }])
    expect(focusSecondsPerTask(result)).toEqual({ Meetings: 3600, Tooling: 1800 })
  })

  it('keeps a call under a minute whose times were edited, so the edit can be undone', async () => {
    await halfTypedRoomDay()
    const module = taskHoursWithFocusOnly([])
    const { date } = assignMeetingsAndTooling(module)
    module.setCallTimes({ date, call: 'brai', start: '09:00', end: null })

    expect(module.dayResult().calls).toMatchObject([
      { name: 'brai', start: '09:00', edited: true, seconds: 40 },
      { name: 'Brainstorm', start: '09:00', end: '10:00' }
    ])
  })

  it('keeps a call of a minute or more whose time a later overlapping call takes nearly all of', async () => {
    await writeFocusLog([
      jitsi('09:00:00', 1, 'Brainstorm'),
      jitsi('09:00:30', 3, 'Ai', retitle),
      jitsi('10:00:00', 1, 'Brainstorm'),
      vsCode('10:00:10'),
      jitsi('10:30:00', 3, 'Ai', retitle),
      event('10:30:00', 'lock')
    ])
    const module = taskHoursWithFocusOnly([])
    assignMeetingsAndTooling(module)

    expect(module.dayResult().calls).toMatchObject([
      { name: 'Brainstorm', start: '09:00', end: '10:00', seconds: 30 },
      { name: 'Ai', start: '09:00', end: '10:30', seconds: 5370 }
    ])
  })

  it('books a call its length rounded to a quarter and divides the rest of the day by focus outside calls', async () => {
    await writeFocusLog([
      vsCode('08:00:00'),
      jitsi('09:00:00', 1, 'Standup'),
      vsCode('09:10:00'),
      jitsi('09:25:00', 1, 'Standup', retitle),
      focus('09:30:00', 3, 'firefox.desktop', 'Docs'),
      // Focus on no task, which takes no share of the day.
      focus('09:45:00', 4, 'org.gnome.Terminal.desktop', 'bash'),
      event('11:00:00', 'lock')
    ])
    const module = taskHoursWithFocusOnly([])
    const { date, meetings } = assignMeetingsAndTooling(module)
    module.assign({ date, entry: 'firefox', task: meetings.id })
    module.setStart({ date, start: '08:00' })
    module.setEnd({ date, end: '11:00' })

    const result = module.dayResult()
    expect(result.calls).toMatchObject([{ name: 'Standup', seconds: 1500 }])
    // The 25-minute call books 0.5 h; the other 2.5 h go 65 to 15 minutes of focus.
    expect(bookedHoursPerTask(result)).toEqual({ Meetings: 1, Tooling: 2 })
    expect(result.dayTotal).toMatchObject({ bookedHours: 3, handSetAndCallsExceed: false })
  })

  it('adds up a task\'s calls before rounding, lets hand-set hours replace them, and warns when calls and hand-set hours exceed the day', async () => {
    await writeFocusLog([
      jitsi('09:00:00', 1, 'Standup'),
      vsCode('09:05:00'),
      jitsi('09:10:00', 1, 'Standup', retitle),
      jitsi('09:30:00', 3, 'Retro', retitle),
      jitsi('09:40:00', 3, 'Retro', retitle),
      event('10:00:00', 'lock')
    ])
    const module = taskHoursWithFocusOnly([])
    const { date, meetings } = assignMeetingsAndTooling(module)
    module.setStart({ date, start: '09:00' })
    module.setEnd({ date, end: '10:00' })
    // Two 10-minute calls book 20 minutes as one quarter, not a quarter each.
    expect(bookedHoursPerTask(module.dayResult())).toEqual({ Meetings: 0.25, Tooling: 0.75 })

    module.setBookedHours({ date, task: meetings.id, hours: '0.5' })
    expect(bookedHoursPerTask(module.dayResult())).toEqual({ Meetings: 0.5, Tooling: 0.5 })

    module.setBookedHours({ date, task: meetings.id, hours: '' })
    const tooling = module.dayResult().tasks.find(task => task.description === 'Tooling')
    module.setBookedHours({ date, task: tooling.id, hours: '1' })
    const exceeding = module.dayResult()
    expect(bookedHoursPerTask(exceeding)).toEqual({ Meetings: 0.25, Tooling: 1 })
    expect(exceeding.dayTotal).toMatchObject({ bookedHours: 1, handSetAndCallsExceed: true })
  })

  it('reads an earlier day\'s calls from that day\'s lines only, ending a call still open at its midnight', async () => {
    const earlierDate = '2026-10-18'
    await writeFocusLog([
      onDate(earlierDate, jitsi('09:00:00', 1, 'Brainstorm')),
      onDate(earlierDate, vsCode('10:00:00')),
      onDate(earlierDate, jitsi('23:00:00', 3, 'Ai')),
      // The same rooms the next morning.
      onDate('2026-10-19', jitsi('08:00:00', 1, 'Brainstorm')),
      onDate('2026-10-19', jitsi('08:30:00', 3, 'Ai'))
    ])

    expect(taskHoursWithFocusOnly([]).dayResult({ date: earlierDate }).calls).toMatchObject([
      { name: 'Brainstorm', start: '09:00', end: '10:00', seconds: 3600 },
      { name: 'Ai', start: '23:00', end: '00:00', seconds: 3600 }
    ])
  })
})

// The same log line, on another date at the same time of day.
function onDate (date, line) {
  return { ...line, time: line.time.replace('2026-10-20', date) }
}

describe('the task-hours result for an earlier day', () => {
  const earlierDate = '2026-10-18'

  it('reads the day from its own lines in a log that runs on past it, and books it from the choices stored for that date', async () => {
    await writeFocusLog([
      onDate('2026-10-17', focus('23:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')),
      onDate(earlierDate, focus('08:00:00', 2, 'code.desktop', `${workspaceTitle} - spec.md`)),
      onDate(earlierDate, focus('10:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')),
      onDate(earlierDate, event('11:00:00', 'lock')),
      onDate('2026-10-19', event('09:00:00', 'unlock')),
      onDate('2026-10-19', focus('09:00:00', 3, 'firefox.desktop', 'Docs')),
      focus('08:00:00', 3, 'firefox.desktop', 'Docs')
    ])
    const module = taskHours()
    const analysis = module.addTask({ date: earlierDate, description: 'Analysis' })
    const tooling = module.addTask({ date: earlierDate, description: 'Tooling' })
    module.assign({ date: earlierDate, entry: workspaceEntry, task: analysis.id })
    module.assign({ date: earlierDate, entry: 'Terminal', task: tooling.id })
    module.setStart({ date: earlierDate, start: '08:00' })
    module.setEnd({ date: earlierDate, end: '11:00' })

    const result = module.dayResult({ date: earlierDate })
    expect(result).toMatchObject({ date: earlierDate, isToday: false })
    expect(focusSecondsPerTask(result)).toEqual({ Analysis: 7200, Tooling: 3600 })
    expect(bookedHoursPerTask(result)).toEqual({ Analysis: 2, Tooling: 1 })
    expect(entryNamed(result, 'firefox')).toBeUndefined()
    // Today keeps its own choices.
    expect(module.dayResult()).toMatchObject({ date: '2026-10-20', isToday: true, start: null, end: null })
  })

  it('ends focus still open at the end of the day at midnight', async () => {
    await writeFocusLog([
      onDate(earlierDate, focus('22:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')),
      onDate('2026-10-19', focus('08:00:00', 2, 'firefox.desktop', 'Docs'))
    ])
    const module = taskHours()
    module.assign({ date: earlierDate, entry: 'Terminal', task: module.addTask({ date: earlierDate, description: 'Tooling' }).id })

    expect(focusSecondsPerTask(module.dayResult({ date: earlierDate }))).toEqual({ Tooling: 7200 })
  })

  it('ends an away spell still open at the end of the day at midnight', async () => {
    await writeFocusLog([
      onDate(earlierDate, focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')),
      onDate(earlierDate, event('16:00:00', 'lock')),
      onDate('2026-10-19', event('08:00:00', 'unlock'))
    ])
    const module = taskHours()
    module.setStart({ date: earlierDate, start: '08:00' })
    module.setEnd({ date: earlierDate, end: '23:30' })

    const result = module.dayResult({ date: earlierDate })
    expect(result.leftOut.stretches).toMatchObject([{ from: '16:00', until: '23:30' }])
    expect(result.dayTotal).toMatchObject({ workSeconds: 28800, bookedHours: 8 })
  })

  it('marks an earlier day without End as incomplete, booking nothing', async () => {
    await writeFocusLog([
      onDate(earlierDate, focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')),
      focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')
    ])
    const module = taskHours()
    module.assign({ date: earlierDate, entry: 'Terminal', task: module.addTask({ date: earlierDate, description: 'Tooling' }).id })
    module.setStart({ date: earlierDate, start: '08:00' })

    const result = module.dayResult({ date: earlierDate })
    expect(result.dayTotal).toMatchObject({ incomplete: true, bookedHours: 0 })
    expect(bookedHoursPerTask(result)).toEqual({ Tooling: 0 })
  })

  it('says a day without window data has none, asking whether the extension runs, and says nothing on a day with data', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()

    expect(module.dayResult({ date: earlierDate }).usageWarning).toBe('No window data on this day. Is the focus-log extension running?')
    vi.setSystemTime(new Date('2026-10-20T07:00:00.000+02:00'))
    expect(module.dayResult().usageWarning).toBe('No window data today. Is the focus-log extension running?')
    vi.setSystemTime(new Date('2026-10-20T12:00:00.000+02:00'))
    expect(module.dayResult().usageWarning).toBe(null)
  })

  it('names the days before and after, with none after today, and refuses a day after today', async () => {
    const module = taskHours()
    expect(module.dayResult({ date: earlierDate })).toMatchObject({ previousDate: '2026-10-17', nextDate: '2026-10-19' })
    expect(module.dayResult({ date: '2026-10-19' })).toMatchObject({ nextDate: '2026-10-20' })
    expect(module.dayResult()).toMatchObject({ date: '2026-10-20', previousDate: '2026-10-19', nextDate: null })
    // The day summer time starts is 23 hours long, and the steps are still calendar days.
    expect(module.dayResult({ date: '2026-03-30' })).toMatchObject({ previousDate: '2026-03-29', nextDate: '2026-03-31' })
    expect(() => module.dayResult({ date: '2026-10-21' })).toThrow('after today')
    expect(() => module.dayResult({ date: '20 October' })).toThrow('not a date')
  })
})

describe('the tasks of a day', () => {
  function descriptions (result) {
    return result.tasks.map(task => task.description)
  }

  it('lists a task added on one day on that day only, in the order added, with or without focus', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()
    module.addTask({ date: '2026-10-19', description: 'Review' })
    module.addTask({ date: '2026-10-19', description: 'Tooling' })

    expect(descriptions(module.dayResult({ date: '2026-10-18' }))).toEqual([])
    expect(descriptions(module.dayResult({ date: '2026-10-19' }))).toEqual(['Review', 'Tooling'])
    expect(descriptions(module.dayResult())).toEqual([])
  })

  it('returns the day\'s own task for a description the day already has, and a separate task for it on another day', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()
    const yesterdays = module.addTask({ date: '2026-10-19', description: 'Review' })
    const todays = module.addTask({ description: 'Review' })

    expect(todays.id).not.toBe(yesterdays.id)
    expect(module.addTask({ description: '  Review ' })).toEqual(todays)
    expect(module.dayResult().tasks).toMatchObject([{ id: todays.id, description: 'Review' }])
  })

  it('renames a task on its own day only, keeping its assignments', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()
    module.addTask({ date: '2026-10-19', description: 'Review' })
    const todays = module.addTask({ description: 'Review' })
    module.assign({ date: '2026-10-20', entry: 'Terminal', task: todays.id })

    module.renameTask({ date: '2026-10-20', task: todays.id, description: ' Code review ' })

    expect(descriptions(module.dayResult())).toEqual(['Code review'])
    expect(entryNamed(module.dayResult(), 'Terminal').task).toBe(todays.id)
    expect(descriptions(module.dayResult({ date: '2026-10-19' }))).toEqual(['Review'])
  })

  it('refuses a rename to a description another task of the day has, saying the task already exists', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()
    module.addTask({ description: 'Review' })
    const tooling = module.addTask({ description: 'Tooling' })

    expect(() => module.renameTask({ date: '2026-10-20', task: tooling.id, description: 'Review' })).toThrow('A task "Review" already exists on 2026-10-20.')
    expect(descriptions(module.dayResult())).toEqual(['Review', 'Tooling'])
    // Renaming a task to its own description is no clash with itself.
    expect(() => module.renameTask({ date: '2026-10-20', task: tooling.id, description: 'Tooling' })).not.toThrow()
    expect(descriptions(module.dayResult())).toEqual(['Review', 'Tooling'])
  })

  it('removes a task with its assignments that day, on entries, chats and site parts, and its hand-set hours, leaving other days alone', async () => {
    await writeFocusLog([
      onDate('2026-10-19', focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')),
      onDate('2026-10-19', event('09:00:00', 'lock')),
      event('08:00:00', 'unlock'),
      focus('08:00:00', 4, 'code.desktop', `${workspaceTitle} - Active learning sampl…`),
      focus('08:30:00', 2, 'brave-browser.desktop', 'Brainstorm | Jitsi Meet - Brave'),
      focus('08:50:00', 3, 'org.gnome.Terminal.desktop', 'bash'),
      event('09:00:00', 'lock')
    ])
    const module = taskHours()
    const yesterdays = module.addTask({ date: '2026-10-19', description: 'Mistake' })
    module.assign({ date: '2026-10-19', entry: 'Terminal', task: yesterdays.id })
    const mistake = module.addTask({ description: 'Mistake' })
    const tooling = module.addTask({ description: 'Tooling' })
    const date = '2026-10-20'
    module.assign({ date, entry: workspaceEntry, task: mistake.id })
    module.assign({ date, entry: workspaceEntry, chat: 'Active learning sampl…', task: mistake.id })
    module.assign({ date, entry: 'Brave · Jitsi', part: 'Brainstorm', task: mistake.id })
    module.assign({ date, entry: 'Terminal', task: tooling.id })
    module.setBookedHours({ date, task: mistake.id, hours: '1' })

    module.removeTask({ date, task: mistake.id })

    const result = module.dayResult()
    expect(result.tasks).toMatchObject([{ id: tooling.id, description: 'Tooling', handSetHours: null }])
    expect(entryNamed(result, workspaceEntry)).toMatchObject({ task: null, chats: [{ name: 'Active learning sampl…', task: null }] })
    expect(entryNamed(result, 'Brave · Jitsi')).toMatchObject({ task: null, parts: [{ name: 'Brainstorm', task: null }] })
    expect(entryNamed(result, 'Terminal').task).toBe(tooling.id)
    expect(result.calls).toMatchObject([{ name: 'Brainstorm', task: null }])
    const yesterday = module.dayResult({ date: '2026-10-19' })
    expect(descriptions(yesterday)).toEqual(['Mistake'])
    expect(entryNamed(yesterday, 'Terminal').task).toBe(yesterdays.id)
  })

  it('refuses to assign an entry, or to hand-set hours, to a task of another day', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()
    const yesterdays = module.addTask({ date: '2026-10-19', description: 'Review' })

    expect(() => module.assign({ date: '2026-10-20', entry: 'Terminal', task: yesterdays.id })).toThrow(`No task with ID ${yesterdays.id} on 2026-10-20.`)
    expect(() => module.setBookedHours({ date: '2026-10-20', task: yesterdays.id, hours: '1' })).toThrow(`No task with ID ${yesterdays.id} on 2026-10-20.`)
    expect(entryNamed(module.dayResult(), 'Terminal').task).toBe(null)
  })

  it('suggests the descriptions of earlier days once each, the most recently used first, adding nothing to the day', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()
    module.addTask({ date: '2026-10-15', description: 'Review' })
    module.addTask({ date: '2026-10-15', description: 'Planning' })
    module.addTask({ date: '2026-10-17', description: 'Tooling' })
    module.addTask({ date: '2026-10-18', description: 'Review' })
    module.addTask({ date: '2026-10-19', description: 'Standup' })
    module.addTask({ date: '2026-10-20', description: 'Today only' })

    expect(module.dayResult().earlierDescriptions).toEqual(['Standup', 'Review', 'Tooling', 'Planning'])
    expect(module.dayResult({ date: '2026-10-18' }).earlierDescriptions).toEqual(['Tooling', 'Review', 'Planning'])
    expect(descriptions(module.dayResult())).toEqual(['Today only'])
  })

  it('suggests only the 15 most recently used descriptions of earlier days', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()
    for (let dayOfMonth = 1; dayOfMonth <= 17; dayOfMonth++) {
      module.addTask({ date: `2026-10-${String(dayOfMonth).padStart(2, '0')}`, description: `Task ${dayOfMonth}` })
    }
    module.addTask({ date: '2026-10-18', description: 'Task 3' })

    expect(module.dayResult().earlierDescriptions).toEqual([
      'Task 3', 'Task 17', 'Task 16', 'Task 15', 'Task 14', 'Task 13', 'Task 12', 'Task 11',
      'Task 10', 'Task 9', 'Task 8', 'Task 7', 'Task 6', 'Task 5', 'Task 4'
    ])
  })
})

describe('converting a task-hours file with one list of tasks for the whole file', () => {
  const oldFile = JSON.stringify({
    tasks: [
      { id: 1, description: 'Analysis', done: true, firstDate: '2026-10-16' },
      { id: 2, description: 'Hand-set', done: false, firstDate: '2026-10-16' },
      { id: 3, description: 'Tooling', done: false, firstDate: '2026-10-17' },
      { id: 4, description: 'Never used', done: false, firstDate: '2026-10-16' },
      { id: 5, description: 'Part only', done: true, firstDate: '2026-10-18' }
    ],
    days: {
      '2026-10-19': {
        start: '08:00',
        end: '10:00',
        handSetQuartersPerTask: { 2: 2 },
        assignments: {
          Terminal: { task: 1, chats: {}, parts: {} },
          [workspaceEntry]: { task: null, chats: { 'Active learning sampl': 3 }, parts: {} }
        }
      },
      '2026-10-18': { assignments: { 'Brave · GitLab': { task: null, chats: {}, parts: { 'perception / tooling': 5 } } } }
    }
  }, null, 2)
  const backupFolder = () => join(dataFolder, 'backups')
  const copyPath = () => join(backupFolder(), 'task-hours-before-per-day-tasks.json')

  function convertingTaskHours () {
    return new TaskHours({ filePath: taskHoursPath, focusLogPath, backupFolder: backupFolder() })
  }

  beforeEach(async () => {
    await writeFocusLog([
      onDate('2026-10-19', focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')),
      onDate('2026-10-19', focus('09:00:00', 2, 'code.desktop', `${workspaceTitle} - Active learning sampl…`)),
      onDate('2026-10-19', event('10:00:00', 'lock'))
    ])
    await writeFile(taskHoursPath, oldFile)
  })

  it('gives each day the tasks it assigned or hand-set, with their IDs and descriptions, and books the same hours', async () => {
    const module = convertingTaskHours()

    const converted = module.dayResult({ date: '2026-10-19' })
    expect(converted.tasks).toMatchObject([
      { id: 1, description: 'Analysis', bookedHours: 0.75 },
      { id: 2, description: 'Hand-set', bookedHours: 0.5, handSetHours: 0.5 },
      { id: 3, description: 'Tooling', bookedHours: 0.75 }
    ])
    expect(module.dayResult({ date: '2026-10-18' }).tasks).toMatchObject([{ id: 5, description: 'Part only' }])
    expect(module.dayResult({ date: '2026-10-17' }).tasks).toEqual([])
    // A task added later takes an ID no converted task has.
    expect(module.addTask({ description: 'New' }).id).toBe(6)
  })

  it('copies the old file to the backup folder before converting, and keeps an existing copy', async () => {
    convertingTaskHours().dayResult()
    expect(await readFile(copyPath(), 'utf8')).toBe(oldFile)
    expect(JSON.parse(await readFile(taskHoursPath, 'utf8'))).not.toHaveProperty('tasks')

    await writeFile(taskHoursPath, oldFile.replace('Analysis', 'Analysis again'))
    expect(convertingTaskHours().dayResult({ date: '2026-10-19' }).tasks[0].description).toBe('Analysis again')
    expect(await readFile(copyPath(), 'utf8')).toBe(oldFile)
  })

  it('leaves the old file as it is when the copy cannot be written', async () => {
    // A file where the backup folder should be, so the copy fails.
    await writeFile(backupFolder(), '')
    expect(() => convertingTaskHours().dayResult()).toThrow('Could not copy')
    expect(await readFile(taskHoursPath, 'utf8')).toBe(oldFile)
  })

  it('leaves the old file as it is when no backup folder is given to copy it to', async () => {
    expect(() => taskHours().dayResult()).toThrow('no backup folder')
    expect(await readFile(taskHoursPath, 'utf8')).toBe(oldFile)
  })

  it('numbers a task added later past every ID a day still points at, even one missing from the old list of tasks', async () => {
    const old = JSON.parse(oldFile)
    old.days['2026-10-17'] = { assignments: { Terminal: { task: 9, chats: {}, parts: {} } }, handSetQuartersPerTask: { 8: 4 } }
    await writeFile(taskHoursPath, JSON.stringify(old))

    expect(convertingTaskHours().addTask({ description: 'New' }).id).toBe(10)
  })
})

describe('when work started today', () => {
  it('is the Start typed for today, else the log\'s first input today, else unknown', async () => {
    await writeFocusLog([
      onDate('2026-10-19', focus('07:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')),
      onDate('2026-10-19', event('18:00:00', 'lock')),
      event('08:05:00', 'unlock'),
      focus('08:05:00', 1, 'org.gnome.Terminal.desktop', 'bash')
    ])
    const module = taskHours()
    module.setStart({ date: '2026-10-19', start: '06:30' })
    expect(module.workStartedAt()).toBe(new Date('2026-10-20T08:05:00.000+02:00').getTime())

    module.setStart({ date: '2026-10-20', start: '07:45' })
    expect(module.workStartedAt()).toBe(new Date('2026-10-20T07:45:00.000+02:00').getTime())

    await writeFocusLog([onDate('2026-10-19', focus('07:00:00', 1, 'org.gnome.Terminal.desktop', 'bash'))])
    module.setStart({ date: '2026-10-20', start: null })
    expect(module.workStartedAt()).toBe(null)
  })

  it('is the log\'s first input today when the Start typed for today is later than now', async () => {
    await writeFocusLog([focus('08:05:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()
    module.setStart({ date: '2026-10-20', start: '22:00' })
    expect(module.workStartedAt()).toBe(new Date('2026-10-20T08:05:00.000+02:00').getTime())
  })
})

describe('the daily backup of the task-hours file', () => {
  function backedUpTaskHours () {
    return new TaskHours({ filePath: taskHoursPath, focusLogPath, backupFolder: join(dataFolder, 'backups') })
  }

  it('copies the file as it was before the first write of a day', async () => {
    const before = JSON.stringify({ lastTaskId: 1, days: { '2026-10-19': { tasks: [{ id: 1, description: 'Earlier task' }] } } })
    await writeFile(taskHoursPath, before)
    backedUpTaskHours().addTask({ description: 'Report' })
    expect(await readFile(join(dataFolder, 'backups', 'task-hours-2026-10-20.json'), 'utf8')).toBe(before)
  })

  it('keeps the day\'s first copy when the file is written again that day', async () => {
    const before = JSON.stringify({ lastTaskId: 0, days: {} })
    await writeFile(taskHoursPath, before)
    const module = backedUpTaskHours()
    module.addTask({ description: 'Report' })
    module.addTask({ description: 'Review' })
    expect(await readFile(join(dataFolder, 'backups', 'task-hours-2026-10-20.json'), 'utf8')).toBe(before)
  })

  it('makes no copy before the file exists, and still writes it', async () => {
    backedUpTaskHours().addTask({ description: 'Report' })
    expect(await readdir(dataFolder)).not.toContain('backups')
    expect(JSON.parse(await readFile(taskHoursPath, 'utf8')).days['2026-10-20'].tasks.map(task => task.description)).toEqual(['Report'])
  })
})

describe('the export for the hours tracker', () => {
  const header = '"Project","Client","Description","Task","User","Group","Email","Tags","Billable","Start Date","Start Time","End Date","End Time","Duration (h)","Duration (decimal)","Billable Rate (USD)","Billable Amount (USD)","Date of creation"\r\n'

  it('writes one Clockify detailed-report row per task with booked hours per day, oldest day first', async () => {
    await writeFocusLog([
      onDate('2026-10-16', focus('08:00:00', 1, 'code.desktop', `${workspaceTitle} - spec.md`)),
      onDate('2026-10-16', focus('10:15:00', 2, 'org.gnome.Terminal.desktop', 'bash')),
      onDate('2026-10-16', event('11:00:00', 'lock')),
      onDate('2026-10-19', event('09:00:00', 'unlock')),
      onDate('2026-10-19', focus('09:00:00', 2, 'org.gnome.Terminal.desktop', 'bash')),
      onDate('2026-10-19', event('10:30:00', 'lock'))
    ])
    const module = taskHours()
    const tooling = module.addTask({ date: '2026-10-16', description: 'Tooling "v2"' })
    const review = module.addTask({ date: '2026-10-16', description: 'Review' })
    module.addTask({ date: '2026-10-16', description: 'Nothing booked' })
    module.assign({ date: '2026-10-16', entry: workspaceEntry, task: tooling.id })
    module.assign({ date: '2026-10-16', entry: 'Terminal', task: review.id })
    module.assign({ date: '2026-10-19', entry: 'Terminal', task: module.addTask({ date: '2026-10-19', description: 'Review' }).id })
    for (const [date, start, end] of [['2026-10-16', '08:00', '11:00'], ['2026-10-19', '09:00', '10:30']]) {
      module.setStart({ date, start })
      module.setEnd({ date, end })
    }

    const exported = module.hoursExport({ from: '2026-10-16', until: '2026-10-19', user: 'Ada Lovelace', email: 'ada@example.com' })

    expect(exported.csv).toBe(header +
      '"","","Tooling ""v2""","","Ada Lovelace","","ada@example.com","","No","16/10/2026","00:00:00","16/10/2026","02:15:00","02:15:00","2.25","0.00","0.00","16/10/2026"\r\n' +
      '"","","Review","","Ada Lovelace","","ada@example.com","","No","16/10/2026","00:00:00","16/10/2026","00:45:00","00:45:00","0.75","0.00","0.00","16/10/2026"\r\n' +
      '"","","Review","","Ada Lovelace","","ada@example.com","","No","19/10/2026","00:00:00","19/10/2026","01:30:00","01:30:00","1.50","0.00","0.00","19/10/2026"\r\n')
    expect(exported.incompleteDays).toEqual([])
  })

  it('leaves out days without Start and End, naming those with window data, and stops at today', async () => {
    await writeFocusLog([
      onDate('2026-10-19', focus('09:00:00', 2, 'org.gnome.Terminal.desktop', 'bash')),
      onDate('2026-10-19', event('10:30:00', 'lock'))
    ])
    const module = taskHours()
    module.assign({ date: '2026-10-19', entry: 'Terminal', task: module.addTask({ date: '2026-10-19', description: 'Review' }).id })

    const exported = module.hoursExport({ from: '2026-10-18', until: '2026-10-31', user: '', email: '' })

    expect(exported.csv).toBe(header)
    expect(exported.incompleteDays).toEqual(['2026-10-19'])
  })

  it('leaves out today while its Start or End is only estimated, naming it as incomplete', async () => {
    await writeFocusLog([focus('08:00:00', 1, 'org.gnome.Terminal.desktop', 'bash')])
    const module = taskHours()
    const date = '2026-10-20'
    module.assign({ date, entry: 'Terminal', task: module.addTask({ description: 'Review' }).id })
    module.setStart({ date, start: '08:00' })

    const exported = module.hoursExport({ from: date, until: date, user: '', email: '' })

    expect(exported.csv).toBe(header)
    expect(exported.incompleteDays).toEqual([date])
  })
})
