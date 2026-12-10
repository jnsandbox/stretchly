import { vi, expect } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import Store from 'electron-store'
import BreaksPlanner from '../app/breaksPlanner'
import defaultSettings from '../app/utils/defaultSettings'
import { scheduleOnRestart } from '../app/utils/restartSchedule.js'

describe('breaksPlanner', () => {
  let settingsFolder = null
  let breaksPlanner = null

  beforeEach(async () => {
    vi.useFakeTimers()
    settingsFolder = await mkdtemp(join(tmpdir(), 'stretchly-breaks-planner-'))
    const settings = new Store({ cwd: settingsFolder, name: 'settings', defaults: defaultSettings })
    settings.set('naturalBreaks', false)
    settings.set('monitorDnd', false)
    breaksPlanner = new BreaksPlanner(settings)
    breaksPlanner.nextBreak()
  })

  afterEach(async () => {
    breaksPlanner.clear()
    vi.useRealTimers()
    await rm(settingsFolder, { recursive: true, force: true })
  })

  it('counts the postpones of the break due next', () => {
    breaksPlanner.postponeCurrentBreak()
    breaksPlanner.postponeCurrentBreak()
    expect(breaksPlanner.postponesOfCurrentBreak).toBe(2)
  })

  it('starts the postpone count again for the next planned break', () => {
    breaksPlanner.postponeCurrentBreak()
    breaksPlanner.nextBreak()
    expect(breaksPlanner.postponesOfCurrentBreak).toBe(0)
  })

  it('starts the postpone count again when skipping ahead to a Mini break', () => {
    breaksPlanner.postponeCurrentBreak()
    breaksPlanner.skipToMicrobreak()
    expect(breaksPlanner.postponesOfCurrentBreak).toBe(0)
  })

  it('starts the postpone count again when skipping ahead to a Long break', () => {
    breaksPlanner.postponeCurrentBreak()
    breaksPlanner.skipToBreak()
    expect(breaksPlanner.postponesOfCurrentBreak).toBe(0)
  })

  it('refuses to postpone a scheduled Long break that used its postpone limit', () => {
    breaksPlanner.nextBreak()
    breaksPlanner.nextBreak()
    expect(breaksPlanner.plannedBreakType).toBe('long')
    expect(breaksPlanner.canPostponeCurrentBreak).toBe(true)
    breaksPlanner.postponeCurrentBreak()
    expect(breaksPlanner.canPostponeCurrentBreak).toBe(false)
  })

  it('plans a Mini break first', () => {
    expect(breaksPlanner.plannedBreakType).toBe('mini')
  })

  it('reports a Long break once skipped ahead to one', () => {
    breaksPlanner.skipToBreak()
    expect(breaksPlanner.plannedBreakType).toBe('long')
  })

  it('reports the break showing while its popup is up', () => {
    breaksPlanner.skipToBreak()
    breaksPlanner.emit('breakStarted', false)
    expect(breaksPlanner.plannedBreakType).toBe('long')
  })

  it('reports no break while paused', () => {
    breaksPlanner.pause(1800000)
    expect(breaksPlanner.plannedBreakType).toBe(null)
  })

  // Each start records whether a skip ahead brought it on, as the break log reports it.
  function recordBreakStarts () {
    const breakStarts = []
    breaksPlanner.on('startMicrobreak', (start) => breakStarts.push(['mini', start?.startedEarly === true]))
    breaksPlanner.on('startBreak', (start) => breakStarts.push(['long', start?.startedEarly === true]))
    return breakStarts
  }

  it('starts a break skipped ahead to at once as started early', () => {
    const breakStarts = recordBreakStarts()
    breaksPlanner.skipToBreak()
    vi.advanceTimersByTime(100)
    expect(breakStarts).toEqual([['long', true]])
  })

  it('starts a break skipped ahead to with a wait as started early when the wait ends', () => {
    const breakStarts = recordBreakStarts()
    breaksPlanner.skipToMicrobreak(600000)
    vi.advanceTimersByTime(599999)
    expect(breakStarts).toEqual([])
    vi.advanceTimersByTime(1)
    expect(breakStarts).toEqual([['mini', true]])
  })

  it('starts a scheduled break as not started early', () => {
    const breakStarts = recordBreakStarts()
    breaksPlanner.settings.set('microbreakNotification', false)
    breaksPlanner.nextBreak()
    vi.advanceTimersByTime(breaksPlanner.settings.get('microbreakInterval'))
    expect(breakStarts).toEqual([['mini', false]])
  })

  it('starts a break skipped ahead to with a wait as started early when a pause delays it', () => {
    const breakStarts = recordBreakStarts()
    breaksPlanner.skipToMicrobreak(600000)
    breaksPlanner.pause(300000)
    breaksPlanner.resume()
    vi.advanceTimersByTime(599999)
    expect(breakStarts).toEqual([])
    vi.advanceTimersByTime(1)
    expect(breakStarts).toEqual([['mini', true]])
  })

  // A break started early shown again after a pause or a restart: its first showing wrote the
  // started-early line.
  function recordStartArguments (planner) {
    const startArguments = []
    planner.on('startMicrobreak', (start) => startArguments.push(['mini', start]))
    planner.on('startBreak', (start) => startArguments.push(['long', start]))
    return startArguments
  }

  it('starts a break started early shown again after a pause as started early and shown again', () => {
    breaksPlanner.on('resumeBreaks', () => breaksPlanner.resume())
    const startArguments = recordStartArguments(breaksPlanner)
    breaksPlanner.skipToBreak(0)
    vi.advanceTimersByTime(0)
    breaksPlanner.emit('breakStarted', false)
    breaksPlanner.pause(60000)
    vi.advanceTimersByTime(60001)
    expect(startArguments).toEqual([['long', { startedEarly: true }], ['long', { startedEarly: true, shownAgain: true }]])
  })

  it.each([
    ['showing', true],
    ['paused while showing', false]
  ])('starts a break started early and %s at quit as started early and shown again after a restart', (_, isShowingAtQuit) => {
    breaksPlanner.skipToBreak(0)
    vi.advanceTimersByTime(0)
    breaksPlanner.emit('breakStarted', false)
    if (!isShowingAtQuit) breaksPlanner.pause(60000)
    const decision = scheduleOnRestart({ savedSchedule: breaksPlanner.savedSchedule(), focusLogLines: [], settings: breaksPlanner.settings, startTime: Date.now() })
    const loadedPlanner = new BreaksPlanner(breaksPlanner.settings)
    loadedPlanner.on('resumeBreaks', () => loadedPlanner.resume())
    const startArguments = recordStartArguments(loadedPlanner)
    loadedPlanner.restoreSchedule(decision)
    vi.advanceTimersByTime(10 * 60000)
    expect(startArguments[0]).toEqual(['long', { startedEarly: true, shownAgain: true }])
    loadedPlanner.clear()
  })

  it('never starts a break skipped ahead to with a wait when a natural break comes first', () => {
    const breakStarts = recordBreakStarts()
    breaksPlanner.settings.set('microbreakNotification', false)
    breaksPlanner.skipToBreak(600000)
    breaksPlanner.naturalBreaksManager.emit('clearBreakScheduler')
    breaksPlanner.naturalBreaksManager.emit('naturalBreakFinished', 300000)
    vi.advanceTimersByTime(breaksPlanner.settings.get('microbreakInterval'))
    expect(breakStarts).toEqual([['mini', false]])
  })

  it('reports the break it cleared when idle clears the schedule, once per idle spell', () => {
    const clearedBreakTypes = []
    breaksPlanner.on('naturalBreakCleared', (breakType) => clearedBreakTypes.push(breakType))
    // The idle monitor repeats this on every check while the idle spell lasts.
    breaksPlanner.naturalBreaksManager.emit('clearBreakScheduler')
    breaksPlanner.naturalBreaksManager.emit('clearBreakScheduler')
    expect(clearedBreakTypes).toEqual(['mini'])
  })

  it('reports the idle time when it restarts the schedule after idle', () => {
    const restartIdleTimes = []
    breaksPlanner.on('naturalBreakRestarted', (idleMilliseconds) => restartIdleTimes.push(idleMilliseconds))
    breaksPlanner.naturalBreaksManager.emit('clearBreakScheduler')
    breaksPlanner.naturalBreaksManager.emit('naturalBreakFinished', 412000)
    expect(restartIdleTimes).toEqual([412000])
  })

  describe('a Long break opening while the user is idle', () => {
    function idleFor (milliseconds) {
      vi.spyOn(breaksPlanner.naturalBreaksManager, 'latestIdleMilliseconds').mockReturnValue(milliseconds)
    }

    it('is shortened by the time the user has been idle', () => {
      idleFor(180000)
      expect(breaksPlanner.longBreakDuration()).toBe(120000)
    })

    it('keeps its full length after under 20 seconds idle', () => {
      idleFor(19999)
      expect(breaksPlanner.longBreakDuration()).toBe(300000)
    })

    it('finishes after the length it started with', () => {
      const finishes = []
      breaksPlanner.on('finishBreak', () => finishes.push(Date.now()))
      breaksPlanner.emit('breakStarted', true, 120000)
      vi.advanceTimersByTime(119999)
      expect(finishes).toHaveLength(0)
      vi.advanceTimersByTime(1)
      expect(finishes).toHaveLength(1)
    })
  })

  it('reports the break it cleared when Do Not Disturb clears the schedule', () => {
    const clearedBreakTypes = []
    breaksPlanner.on('doNotDisturbCleared', (breakType) => clearedBreakTypes.push(breakType))
    breaksPlanner.dndManager.isOnDnd = true
    breaksPlanner.dndManager.emit('dndStarted')
    expect(clearedBreakTypes).toEqual(['mini'])
  })

  it('reports nothing when Do Not Disturb switches on while paused', () => {
    const doNotDisturbEvents = []
    breaksPlanner.on('doNotDisturbCleared', () => doNotDisturbEvents.push('cleared'))
    breaksPlanner.on('doNotDisturbRestarted', () => doNotDisturbEvents.push('restarted'))
    breaksPlanner.pause(1800000)
    breaksPlanner.dndManager.isOnDnd = true
    breaksPlanner.dndManager.emit('dndStarted')
    expect(doNotDisturbEvents).toEqual([])
  })

  it('reports the restart when Do Not Disturb switching off restarts the schedule', () => {
    let restartCount = 0
    breaksPlanner.on('doNotDisturbRestarted', () => restartCount++)
    breaksPlanner.dndManager.isOnDnd = true
    breaksPlanner.dndManager.emit('dndStarted')
    breaksPlanner.dndManager.isOnDnd = false
    breaksPlanner.dndManager.emit('dndFinished')
    expect(restartCount).toBe(1)
    expect(breaksPlanner.plannedBreakType).toBe('mini')
  })

  // stretchly skips resuming while it believes Do Not Disturb is on, which would leave
  // the pause unended in the break log.
  it('ends a timed pause with Do Not Disturb marked off, though it was on before the pause', async () => {
    breaksPlanner.settings.set('monitorDnd', true)
    vi.spyOn(breaksPlanner.dndManager, '_doNotDisturb').mockResolvedValue(true)
    breaksPlanner.doNotDisturb(true)
    await vi.advanceTimersByTimeAsync(breaksPlanner.settings.get('monitorDndCheckInterval'))
    expect(breaksPlanner.dndManager.isOnDnd).toBe(true)
    const doNotDisturbStatesAtResume = []
    breaksPlanner.on('resumeBreaks', () => doNotDisturbStatesAtResume.push(breaksPlanner.dndManager.isOnDnd))
    breaksPlanner.pause(1800000)
    await vi.advanceTimersByTimeAsync(1800000)
    expect(doNotDisturbStatesAtResume).toEqual([false])
    breaksPlanner.dndManager.stop()
  })

  describe('when a pause ends', () => {
    const oneMinute = 60 * 1000
    const warningMilliseconds = 2 * oneMinute
    let startedAt = null
    let breakEvents = null

    // Wires the planner as the main process does, recording each warning and break start
    // with the minutes since the test began.
    beforeEach(() => {
      breaksPlanner.settings.set('microbreakNotificationInterval', warningMilliseconds)
      breaksPlanner.nextBreak()
      startedAt = Date.now()
      breakEvents = []
      const minutesSinceStart = () => (Date.now() - startedAt) / oneMinute
      breaksPlanner.on('startMicrobreakNotification', () => {
        breakEvents.push(['warning', minutesSinceStart()])
        breaksPlanner.nextBreakAfterNotification()
      })
      breaksPlanner.on('startMicrobreak', () => {
        breakEvents.push(['mini', minutesSinceStart()])
        breaksPlanner.emit('microbreakStarted', true)
      })
      breaksPlanner.on('resumeBreaks', () => breaksPlanner.resume())
    })

    it('brings the break that was coming as many minutes after the pause as were left before it', () => {
      vi.advanceTimersByTime(5 * oneMinute)
      breaksPlanner.pause(20 * oneMinute)
      vi.advanceTimersByTime(30 * oneMinute)
      expect(breakEvents).toEqual([['warning', 28], ['mini', 30]])
    })

    it('brings the break that was coming the same way after a Resume', () => {
      vi.advanceTimersByTime(5 * oneMinute)
      breaksPlanner.pause(30 * oneMinute)
      vi.advanceTimersByTime(5 * oneMinute)
      breaksPlanner.resume()
      vi.advanceTimersByTime(10 * oneMinute)
      expect(breakEvents).toEqual([['warning', 13], ['mini', 15]])
    })

    it('brings the break without a second warning when the warning came before the pause', () => {
      vi.advanceTimersByTime(9 * oneMinute)
      breaksPlanner.pause(10 * oneMinute)
      vi.advanceTimersByTime(15 * oneMinute)
      expect(breakEvents).toEqual([['warning', 8], ['mini', 20]])
    })

    it('shows a break that was showing at the pause again, with the postpones it had', () => {
      vi.advanceTimersByTime(10 * oneMinute)
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(2 * oneMinute)
      breaksPlanner.pause(10 * oneMinute)
      vi.advanceTimersByTime(10 * oneMinute - 1)
      expect(breakEvents).toEqual([['warning', 8], ['mini', 10], ['mini', 12]])
      vi.advanceTimersByTime(2)
      const [breakType, minute] = breakEvents.at(-1)
      expect(breakType).toBe('mini')
      expect(minute).toBeCloseTo(22, 3)
      expect(breaksPlanner.postponesNumber).toBe(1)
      expect(breaksPlanner.postponesOfCurrentBreak).toBe(1)
    })

    it('keeps the point the first pause saved when paused again while paused', () => {
      vi.advanceTimersByTime(5 * oneMinute)
      breaksPlanner.pause(10 * oneMinute)
      vi.advanceTimersByTime(5 * oneMinute)
      breaksPlanner.pause(10 * oneMinute)
      vi.advanceTimersByTime(15 * oneMinute)
      expect(breakEvents).toEqual([['warning', 23], ['mini', 25]])
    })

    it('drops the saved break when Do Not Disturb is on at the end of the pause', async () => {
      breaksPlanner.settings.set('monitorDnd', true)
      vi.spyOn(breaksPlanner.dndManager, '_doNotDisturb').mockResolvedValue(true)
      await vi.advanceTimersByTimeAsync(10 * oneMinute)
      breaksPlanner.pause(10 * oneMinute)
      await vi.advanceTimersByTimeAsync(10 * oneMinute + oneMinute)
      expect(breakEvents).toEqual([['warning', 8], ['mini', 10]])
      expect(breaksPlanner.dndManager.isOnDnd).toBe(true)
      breaksPlanner.dndManager._doNotDisturb.mockResolvedValue(false)
      await vi.advanceTimersByTimeAsync(breaksPlanner.settings.get('monitorDndCheckInterval'))
      expect(breaksPlanner.timeToNextBreak).toBe(breaksPlanner.settings.get('microbreakInterval'))
      breaksPlanner.dndManager.stop()
    })
  })

  describe('a schedule saved and loaded again', () => {
    const oneMinute = 60 * 1000

    // A planner started from what this one saved, as a quick restart would start it.
    function plannerLoadedFrom (savedPlanner) {
      const savedSchedule = JSON.parse(JSON.stringify(savedPlanner.savedSchedule()))
      const decision = scheduleOnRestart({ savedSchedule, focusLogLines: [], settings: savedPlanner.settings, startTime: Date.now() })
      const loadedPlanner = new BreaksPlanner(savedPlanner.settings)
      loadedPlanner.restoreSchedule(decision)
      return loadedPlanner
    }

    function nextBreakOf (planner) {
      return {
        timeToNextBreak: planner.timeToNextBreak,
        plannedBreakType: planner.plannedBreakType,
        postponesNumber: planner.postponesNumber,
        postponesOfCurrentBreak: planner.postponesOfCurrentBreak
      }
    }

    it('gives the same next break, kind and postpones', () => {
      vi.advanceTimersByTime(3 * oneMinute)
      breaksPlanner.postponeCurrentBreak()
      const loadedPlanner = plannerLoadedFrom(breaksPlanner)
      expect(nextBreakOf(loadedPlanner)).toEqual(nextBreakOf(breaksPlanner))
      expect(loadedPlanner.postponesNumber).toBe(1)
      loadedPlanner.clear()
    })

    it('gives the same Long break and keeps its place in the mini/Long cycle', () => {
      breaksPlanner.nextBreak()
      breaksPlanner.nextBreak()
      expect(breaksPlanner.plannedBreakType).toBe('long')
      const loadedPlanner = plannerLoadedFrom(breaksPlanner)
      expect(nextBreakOf(loadedPlanner)).toEqual(nextBreakOf(breaksPlanner))
      loadedPlanner.nextBreak()
      expect(loadedPlanner.plannedBreakType).toBe('mini')
      loadedPlanner.clear()
    })

    it('warns before the loaded break and starts it when it is due', () => {
      vi.advanceTimersByTime(3 * oneMinute)
      const loadedPlanner = plannerLoadedFrom(breaksPlanner)
      const breakEvents = []
      loadedPlanner.on('startMicrobreakNotification', () => {
        breakEvents.push(['warning', Date.now()])
        loadedPlanner.nextBreakAfterNotification()
      })
      loadedPlanner.on('startMicrobreak', () => breakEvents.push(['mini', Date.now()]))
      const dueAt = Date.now() + 7 * oneMinute
      vi.advanceTimersByTime(7 * oneMinute)
      expect(breakEvents).toEqual([
        ['warning', dueAt - loadedPlanner.settings.get('microbreakNotificationInterval')],
        ['mini', dueAt]
      ])
      loadedPlanner.clear()
    })

    it('saves a break showing at quit as due at once, with its postpones', () => {
      breaksPlanner.postponeCurrentBreak()
      breaksPlanner.skipToMicrobreak()
      breaksPlanner.emit('microbreakStarted', false)
      const savedNextBreak = breaksPlanner.savedSchedule().nextBreak
      expect(Date.parse(savedNextBreak.dueAt)).toBe(Date.now())
      expect(savedNextBreak.breakType).toBe('mini')
      expect(savedNextBreak.cyclePlace.postponesNumber).toBe(1)
    })

    it('gives the same next break after an early break was postponed', () => {
      vi.advanceTimersByTime(2 * oneMinute)
      breaksPlanner.skipToBreak(0)
      vi.advanceTimersByTime(0)
      breaksPlanner.postponeCurrentBreak()
      const loadedPlanner = plannerLoadedFrom(breaksPlanner)
      expect(nextBreakOf(loadedPlanner)).toEqual(nextBreakOf(breaksPlanner))
      expect(loadedPlanner.timeToNextBreak).toBe(8 * oneMinute)
      loadedPlanner.clear()
    })

    it('brings the break that was due at its time when an early break showing at quit is postponed', () => {
      breaksPlanner.settings.set('breakPostponeTime', oneMinute)
      vi.advanceTimersByTime(2 * oneMinute)
      breaksPlanner.skipToBreak(0)
      vi.advanceTimersByTime(0)
      breaksPlanner.emit('breakStarted', false)
      const loadedPlanner = plannerLoadedFrom(breaksPlanner)
      expect(loadedPlanner.plannedBreakType).toBe('long')
      expect(loadedPlanner.timeToNextBreak).toBe(oneMinute)
      vi.advanceTimersByTime(oneMinute)
      loadedPlanner.postponeCurrentBreak()
      expect(loadedPlanner.plannedBreakType).toBe('mini')
      expect(loadedPlanner.timeToNextBreak).toBe(7 * oneMinute)
      loadedPlanner.clear()
    })

    it('carries on a pause until its end and then brings the break that was coming', () => {
      vi.advanceTimersByTime(5 * oneMinute)
      breaksPlanner.pause(20 * oneMinute)
      vi.advanceTimersByTime(oneMinute)
      const loadedPlanner = plannerLoadedFrom(breaksPlanner)
      loadedPlanner.on('resumeBreaks', () => loadedPlanner.resume())
      expect(loadedPlanner.isPaused).toBe(true)
      expect(loadedPlanner.plannedBreakType).toBe(null)
      vi.advanceTimersByTime(19 * oneMinute)
      expect(loadedPlanner.isPaused).toBe(false)
      expect(loadedPlanner.plannedBreakType).toBe('mini')
      expect(loadedPlanner.timeToNextBreak).toBe(5 * oneMinute)
      loadedPlanner.clear()
    })

    it('keeps the break an early break stepped in front of across a pause and a restart', () => {
      breaksPlanner.settings.set('breakPostponeTime', oneMinute)
      vi.advanceTimersByTime(2 * oneMinute)
      breaksPlanner.skipToBreak(0)
      vi.advanceTimersByTime(0)
      breaksPlanner.emit('breakStarted', false)
      breaksPlanner.pause(oneMinute)
      const loadedPlanner = plannerLoadedFrom(breaksPlanner)
      loadedPlanner.on('resumeBreaks', () => loadedPlanner.resume())
      vi.advanceTimersByTime(oneMinute)
      expect(loadedPlanner.plannedBreakType).toBe('long')
      loadedPlanner.postponeCurrentBreak()
      expect(loadedPlanner.plannedBreakType).toBe('mini')
      expect(loadedPlanner.timeToNextBreak).toBe(7 * oneMinute)
      loadedPlanner.clear()
    })

    it('saves no next break while none is planned', () => {
      breaksPlanner.pause(oneMinute)
      expect(breaksPlanner.savedSchedule().nextBreak).toBe(null)
    })

    it('reports each change to the schedule, so it can be saved', () => {
      const changes = []
      breaksPlanner.on('scheduleChanged', () => changes.push(breaksPlanner.plannedBreakType))
      breaksPlanner.postponeCurrentBreak()
      breaksPlanner.skipToBreak()
      breaksPlanner.clear()
      expect(changes).toEqual(['mini', 'long', null])
    })
  })

  describe('a break started early and then postponed', () => {
    const oneMinute = 60 * 1000
    let startedAt = null
    let breakEvents = null

    // Wires the planner as the main process does, recording each warning and break start
    // with the minutes since the test began.
    beforeEach(() => {
      breaksPlanner.settings.set('microbreakNotificationInterval', oneMinute)
      breaksPlanner.settings.set('breakNotificationInterval', oneMinute)
      breaksPlanner.settings.set('microbreakPostponeTime', 2 * oneMinute)
      breaksPlanner.settings.set('breakPostponeTime', 5 * oneMinute)
      breaksPlanner.nextBreak()
      startedAt = Date.now()
      breakEvents = []
      const minutesSinceStart = () => (Date.now() - startedAt) / oneMinute
      for (const breakType of ['mini', 'long']) {
        const eventSuffix = breakType === 'mini' ? 'Microbreak' : 'Break'
        breaksPlanner.on(`start${eventSuffix}Notification`, () => {
          breakEvents.push([`${breakType} warning`, minutesSinceStart()])
          breaksPlanner.nextBreakAfterNotification()
        })
        breaksPlanner.on(`start${eventSuffix}`, () => {
          breakEvents.push([breakType, minutesSinceStart()])
          breaksPlanner.emit(breakType === 'mini' ? 'microbreakStarted' : 'breakStarted', false)
        })
        breaksPlanner.on(`finish${eventSuffix}`, () => breaksPlanner.nextBreak())
      }
    })

    it('brings the break that was due at its time when skipped ahead to a Long break', () => {
      vi.advanceTimersByTime(2 * oneMinute)
      breaksPlanner.skipToBreak(0)
      vi.advanceTimersByTime(0)
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(8 * oneMinute)
      expect(breakEvents).toEqual([['long', 2], ['mini warning', 9], ['mini', 10]])
    })

    it('brings the break that was due at the end of the postpone when that is later', () => {
      vi.advanceTimersByTime(7 * oneMinute)
      breaksPlanner.skipToBreak(0)
      vi.advanceTimersByTime(0)
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(5 * oneMinute)
      expect(breakEvents).toEqual([['long', 7], ['mini warning', 11], ['mini', 12]])
    })

    it('brings the Mini break that was due at the end of a Mini break started early when its postpone ends later', () => {
      vi.advanceTimersByTime(8.5 * oneMinute)
      breaksPlanner.skipToMicrobreak(0)
      vi.advanceTimersByTime(0)
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(2 * oneMinute)
      expect(breakEvents).toEqual([['mini', 8.5], ['mini warning', 9.5], ['mini', 10.5]])
    })

    it('brings the Long break that was due at its time when skipped ahead to a Mini break', () => {
      breaksPlanner.nextBreak()
      expect(breaksPlanner.plannedBreakType).toBe('long')
      vi.advanceTimersByTime(2 * oneMinute)
      breaksPlanner.skipToMicrobreak(0)
      vi.advanceTimersByTime(0)
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(8 * oneMinute)
      expect(breakEvents).toEqual([['mini', 2], ['long warning', 9], ['long', 10]])
    })

    it('leaves the postpones of the break that was due as they were', () => {
      breaksPlanner.settings.set('microbreakPostponesLimit', 2)
      vi.advanceTimersByTime(10 * oneMinute)
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(oneMinute / 2)
      breaksPlanner.skipToBreak(0)
      vi.advanceTimersByTime(0)
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(5 * oneMinute)
      expect(breakEvents).toEqual([['mini warning', 9], ['mini', 10], ['long', 10.5], ['mini warning', 14.5], ['mini', 15.5]])
      expect(breaksPlanner.canPostponeCurrentBreak).toBe(true)
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(2 * oneMinute)
      expect(breakEvents.at(-1)).toEqual(['mini', 17.5])
      expect(breaksPlanner.canPostponeCurrentBreak).toBe(false)
    })

    it('offers a postpone on the early break though the break that was due used all of its own', () => {
      vi.advanceTimersByTime(10 * oneMinute)
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(oneMinute / 2)
      breaksPlanner.skipToBreak(0)
      vi.advanceTimersByTime(0)
      expect(breakEvents.at(-1)).toEqual(['long', 10.5])
      expect(breaksPlanner.canPostponeCurrentBreak).toBe(true)
    })

    it('keeps the break that was due across a pause taken while the early break shows', () => {
      breaksPlanner.on('resumeBreaks', () => breaksPlanner.resume())
      vi.advanceTimersByTime(2 * oneMinute)
      breaksPlanner.skipToBreak(0)
      vi.advanceTimersByTime(0)
      breaksPlanner.pause(oneMinute)
      // A break due at once after a pause comes a timer tick later.
      vi.advanceTimersByTime(oneMinute + 1)
      expect(breakEvents.map(([breakType, minute]) => [breakType, Math.round(minute)])).toEqual([['long', 2], ['long', 3]])
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(7 * oneMinute)
      expect(breakEvents.slice(2)).toEqual([['mini warning', 9], ['mini', 10]])
    })

    it('starts the schedule over when the early break is sat through', () => {
      vi.advanceTimersByTime(2 * oneMinute)
      breaksPlanner.skipToBreak(0)
      vi.advanceTimersByTime(breaksPlanner.settings.get('breakDuration') + 10 * oneMinute)
      expect(breakEvents).toEqual([['long', 2], ['mini warning', 16], ['mini', 17]])
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(2 * oneMinute)
      expect(breakEvents.slice(3)).toEqual([['mini warning', 18], ['mini', 19]])
    })

    it('starts the schedule over when the early break is closed before its end', () => {
      vi.advanceTimersByTime(2 * oneMinute)
      breaksPlanner.skipToBreak(0)
      vi.advanceTimersByTime(oneMinute)
      breaksPlanner.nextBreak()
      vi.advanceTimersByTime(10 * oneMinute)
      expect(breakEvents).toEqual([['long', 2], ['mini warning', 12], ['mini', 13]])
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(2 * oneMinute)
      expect(breakEvents.slice(3)).toEqual([['mini warning', 14], ['mini', 15]])
    })
  })
})
