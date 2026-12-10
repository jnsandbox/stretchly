import Scheduler from './utils/scheduler.js'
import EventEmitter from 'events'
import NaturalBreaksManager from './utils/naturalBreaksManager.js'
import DndManager from './utils/dndManager.js'
import AppExclusionsManager from './utils/appExclusionsManager.js'
import GnomeSession from './utils/gnomeSession.js'
import log from 'electron-log/main.js'
import { intervalBetweenBreaks, settingsPrefixAtCyclePosition, settingsPrefixOfBreakType } from './utils/breakTypes.js'

// The idle time from which the natural-break monitor counts the user as away.
const idleCountsAsAwayMilliseconds = 20000

class BreaksPlanner extends EventEmitter {
  constructor (settings) {
    super()
    this.settings = settings
    this.breakNumber = 0
    this.postponesNumber = 0
    // postponesNumber, which the postpone limit reads, survives a skip ahead; this count
    // does not, so the break log reports postpones of the break actually showing.
    this.postponesOfCurrentBreak = 0
    this.scheduler = null
    this.isPaused = false
    // Where the schedule stood when a pause began, to pick up from when it ends.
    this.pointToResumeFrom = null
    // Postponing a break started early brings back the break it stepped in front of;
    // any other end of the early break drops it.
    this.breakReplacedBySkip = null
    this.pollersSuspended = false
    this.areSchedulesHeld = false
    this.gnomeSession = new GnomeSession()
    this.naturalBreaksManager = new NaturalBreaksManager(settings, this.gnomeSession)
    this.dndManager = new DndManager(settings)
    this.appExclusionsManager = new AppExclusionsManager(settings)

    this.on('microbreakStarted', (shouldPlaySound) => {
      const interval = this.settings.get('microbreakDuration')
      this.scheduler = new Scheduler(() => this.emit('finishMicrobreak', shouldPlaySound, true), interval, 'finishMicrobreak')
      this._planScheduler()
    })

    this.on('breakStarted', (shouldPlaySound, duration = this.settings.get('breakDuration')) => {
      this.scheduler = new Scheduler(() => this.emit('finishBreak', shouldPlaySound, true), duration, 'finishBreak')
      this._planScheduler()
    })

    this.naturalBreaksManager.on('clearBreakScheduler', () => {
      if (!this.isPaused && this.scheduler.reference !== 'finishMicrobreak' && this.scheduler.reference !== 'finishBreak' && this.scheduler.reference !== null) {
        this.emit('naturalBreakCleared', this.plannedBreakType)
        this.clear()
        log.info('Stretchly: pausing breaks because of idle time')
      }
    })

    this.naturalBreaksManager.on('naturalBreakFinished', (idleMilliseconds) => {
      if (!this.isPaused && this.scheduler.reference !== 'finishMicrobreak' && this.scheduler.reference !== 'finishBreak' && !this.dndManager.isOnDnd) {
        this.reset()
        log.info('Stretchly: resuming breaks after idle time')
        this.emit('naturalBreakRestarted', idleMilliseconds)
        this.emit('updateToolTip')
      }
    })

    this.dndManager.on('dndStarted', () => {
      if (!this.isPaused && this.scheduler.reference !== 'finishMicrobreak' && this.scheduler.reference !== 'finishBreak' && this.scheduler.reference !== null) {
        this.emit('doNotDisturbCleared', this.plannedBreakType)
        this.clear()
        log.info('Stretchly: pausing breaks for Do Not Distrub')
        this.emit('updateToolTip')
      } else {
        this.dndManager.isOnDnd = false
      }
    })

    this.dndManager.on('dndFinished', () => {
      if (!this.isPaused && this.scheduler.reference !== 'finishMicrobreak' && this.scheduler.reference !== 'finishBreak') {
        this.reset()
        log.info('Stretchly: resuming breaks for Do Not Distrub')
        this.emit('doNotDisturbRestarted')
        this.emit('updateToolTip')
      }
    })

    this.appExclusionsManager.on('appExclusionStarted', (rule, exclusion) => {
      if (rule === 'pause') {
        if (!this.isPaused && this.scheduler.reference !== 'finishMicrobreak' && this.scheduler.reference !== 'finishBreak' && this.scheduler.reference !== null) {
          this.clear()
          log.info(`Stretchly: pausing breaks as 'pause' exclusion found running: '${exclusion}'`)
          this.emit('updateToolTip')
        } else if (!this.isPaused && this.scheduler.reference === 'finishBreak') {
          this.emit('finishBreak', false, false)
          this.clear()
          log.info(`Stretchly: closing current and pausing breaks as 'pause' exclusion found running: '${exclusion}'`)
          this.emit('updateToolTip')
        } else if (!this.isPaused && this.scheduler.reference === 'finishMicrobreak') {
          this.emit('finishMicrobreak', false, false)
          this.clear()
          log.info(`Stretchly: closing current and pausing breaks as 'pause' exclusion found running: '${exclusion}'`)
          this.emit('updateToolTip')
        } else {
          this.appExclusionsManager.isOnAppExclusion = false
        }
      } else if (rule === 'resume') {
        if (!this.isPaused && this.scheduler.reference !== 'finishMicrobreak' && this.scheduler.reference !== 'finishBreak') {
          this.reset()
          log.info(`Stretchly: resuming breaks as 'resume' exclusion found running: '${exclusion}'`)
          this.emit('updateToolTip')
        }
      }
    })

    this.appExclusionsManager.on('appExclusionFinished', (rule) => {
      if (rule === 'pause') {
        if (!this.isPaused && this.scheduler.reference !== 'finishMicrobreak' && this.scheduler.reference !== 'finishBreak') {
          this.reset()
          log.info("Stretchly: resuming breaks as no 'pause' exclusion found running")
          this.emit('updateToolTip')
        }
      } else if (rule === 'resume') {
        if (!this.isPaused && this.scheduler.reference !== 'finishMicrobreak' && this.scheduler.reference !== 'finishBreak' && this.scheduler.reference !== null) {
          this.clear()
          log.info("Stretchly: pausing breaks as no 'resume' exclusion found running")
          this.emit('updateToolTip')
        } else {
          this.appExclusionsManager.isOnAppExclusion = true
        }
      }
    })
  }

  nextBreak () {
    this.postponesNumber = 0
    this.postponesOfCurrentBreak = 0
    this.breakReplacedBySkip = null
    if (this.scheduler) this.scheduler.cancel()
    const shouldBreak = this.settings.get('break')
    const shouldMicrobreak = this.settings.get('microbreak')
    const interval = intervalBetweenBreaks(this.settings)
    const breakNotification = this.settings.get('breakNotification')
    const breakNotificationInterval = this.settings.get('breakNotificationInterval')
    const microbreakNotification = this.settings.get('microbreakNotification')
    const microbreakNotificationInterval = this.settings.get('microbreakNotificationInterval')
    if (!shouldBreak && shouldMicrobreak) {
      if (microbreakNotification) {
        this.scheduler = new Scheduler(() => this.emit('startMicrobreakNotification'), interval - microbreakNotificationInterval, 'startMicrobreakNotification')
      } else {
        this.scheduler = new Scheduler(() => this.emit('startMicrobreak'), interval, 'startMicrobreak')
      }
    } else if (shouldBreak && !shouldMicrobreak) {
      if (breakNotification) {
        this.scheduler = new Scheduler(() => this.emit('startBreakNotification'), interval - breakNotificationInterval, 'startBreakNotification')
      } else {
        this.scheduler = new Scheduler(() => this.emit('startBreak'), interval, 'startBreak')
      }
    } else if (shouldBreak && shouldMicrobreak) {
      this.breakNumber = this.breakNumber + 1
      const breakInterval = this.settings.get('breakInterval') + 1
      if (this.breakNumber % breakInterval === 0) {
        if (breakNotification) {
          this.scheduler = new Scheduler(() => this.emit('startBreakNotification'), interval - breakNotificationInterval, 'startBreakNotification')
        } else {
          this.scheduler = new Scheduler(() => this.emit('startBreak'), interval, 'startBreak')
        }
      } else {
        if (microbreakNotification) {
          this.scheduler = new Scheduler(() => this.emit('startMicrobreakNotification'), interval - microbreakNotificationInterval, 'startMicrobreakNotification')
        } else {
          this.scheduler = new Scheduler(() => this.emit('startMicrobreak'), interval, 'startMicrobreak')
        }
      }
    }
    this._planScheduler()
  }

  nextBreakAfterNotification () {
    this.scheduler.cancel()
    const scheduledBreakType = this._scheduledBreakType
    const breakNotificationInterval = this.settings.get(`${scheduledBreakType}NotificationInterval`)
    const eventName = this._startEventName(scheduledBreakType)
    this.scheduler = new Scheduler(() => this.emit(eventName), breakNotificationInterval, eventName)
    this._planScheduler()
  }

  // Time the user has already spent away from the keyboard counts toward a Long break.
  // Shorter idle is a pause to read, not time away.
  longBreakDuration () {
    const breakDuration = this.settings.get('breakDuration')
    const idleMilliseconds = this.naturalBreaksManager.latestIdleMilliseconds()
    if (idleMilliseconds < idleCountsAsAwayMilliseconds) return breakDuration
    return Math.max(breakDuration - idleMilliseconds, 0)
  }

  postponeCurrentBreak () {
    this.scheduler.cancel()
    const postponeTime = this.settings.get(`${this._scheduledBreakType}PostponeTime`)
    const breakReplacedBySkip = this.breakReplacedBySkip
    if (breakReplacedBySkip) {
      // The early break is dropped and its postpone counts against nothing.
      this._restorePlannedBreak({ cyclePlace: breakReplacedBySkip.cyclePlace, keptBreak: null })
      this._planBreakIn(Math.max(breakReplacedBySkip.dueAt - Date.now(), postponeTime))
    } else {
      this.postponesNumber += 1
      this.postponesOfCurrentBreak += 1
      this._planBreakIn(postponeTime)
    }
    this.emit('updateToolTip')
  }

  _planBreakIn (timeUntilBreak, startArguments) {
    const { func, timeLeft, reference } = this._breakTimerIn(timeUntilBreak, this._scheduledBreakType, startArguments)
    this.scheduler = new Scheduler(func, timeLeft, reference)
    this._planScheduler()
  }

  // The warning, or the start when the break comes sooner than its warning would. A break
  // with startArguments starts without a warning, as a skip ahead does, so they reach its start.
  _breakTimerIn (timeUntilBreak, scheduledBreakType, startArguments) {
    const startEventName = this._startEventName(scheduledBreakType)
    const notification = this.settings.get(`${scheduledBreakType}Notification`)
    const notificationInterval = this.settings.get(`${scheduledBreakType}NotificationInterval`)
    if (!startArguments && notification && timeUntilBreak > notificationInterval) {
      const warningEventName = `${startEventName}Notification`
      return { func: () => this.emit(warningEventName), timeLeft: timeUntilBreak - notificationInterval, reference: warningEventName }
    }
    return { func: () => this.emit(startEventName, startArguments), timeLeft: timeUntilBreak, reference: startEventName }
  }

  // 'startMicrobreak' or 'startBreak' for 'microbreak' or 'break'.
  _startEventName (scheduledBreakType) {
    return `start${scheduledBreakType.charAt(0).toUpperCase() + scheduledBreakType.slice(1)}`
  }

  // A break started early goes by its own postpones; the limit counts the postpones of
  // the break it stepped in front of only once that break comes back.
  get canPostponeCurrentBreak () {
    const settingsPrefix = settingsPrefixOfBreakType[this.plannedBreakType]
    if (!settingsPrefix) return false
    const postponesLimit = this.settings.get(`${settingsPrefix}PostponesLimit`)
    const postponesUsed = this.breakReplacedBySkip ? this.postponesOfCurrentBreak : this.postponesNumber
    return this.settings.get(`${settingsPrefix}Postpone`) && postponesUsed < postponesLimit && postponesLimit > 0
  }

  // A second skip ahead keeps the break the first one stepped in front of.
  _rememberBreakReplacedBySkip () {
    if (this.breakReplacedBySkip || this.plannedBreakType === null) return
    this.breakReplacedBySkip = {
      breakType: this.plannedBreakType,
      cyclePlace: this._cyclePlace,
      // A showing break has no time left and is due at once.
      dueAt: Date.now() + Math.max(this.timeToNextBreak ?? 0, 0)
    }
  }

  skipToMicrobreak (delay = 100) {
    this._rememberBreakReplacedBySkip()
    this.scheduler.cancel()
    this.postponesOfCurrentBreak = 0
    const shouldBreak = this.settings.get('break')
    const shouldMicrobreak = this.settings.get('microbreak')
    if (shouldBreak && shouldMicrobreak) {
      const breakInterval = this.settings.get('breakInterval') + 1
      if (this.breakNumber % breakInterval === 0) {
        this.breakNumber = 1
      }
    }
    // The flag reaches only a start this skip brings on; a pause or clear cancels it with the scheduler.
    this.scheduler = new Scheduler(() => this.emit('startMicrobreak', { startedEarly: true }), delay, 'startMicrobreak')
    this._planScheduler()
    this.emit('updateToolTip')
  }

  skipToBreak (delay = 100) {
    this._rememberBreakReplacedBySkip()
    this.scheduler.cancel()
    this.postponesOfCurrentBreak = 0
    const shouldBreak = this.settings.get('break')
    const shouldMicrobreak = this.settings.get('microbreak')
    if (shouldBreak && shouldMicrobreak) {
      const breakInterval = this.settings.get('breakInterval') + 1
      this.breakNumber = breakInterval
    }
    this.scheduler = new Scheduler(() => this.emit('startBreak', { startedEarly: true }), delay, 'startBreak')
    this._planScheduler()
    this.emit('updateToolTip')
  }

  clear () {
    this.scheduler?.cancel()
    this.breakNumber = 0
    this.postponesNumber = 0
    this.postponesOfCurrentBreak = 0
    this.pointToResumeFrom = null
    this.breakReplacedBySkip = null
    this.emit('scheduleChanged')
  }

  pause (milliseconds) {
    const pointToResumeFrom = this.isPaused ? this.pointToResumeFrom : this._currentPoint()
    this.clear()
    this.pointToResumeFrom = pointToResumeFrom
    this.isPaused = true
    this.pollersSuspended = true
    this.naturalBreaksManager.stop()
    this.dndManager.stop()
    this.appExclusionsManager.stop()
    this.scheduler = new Scheduler(() => this.emit('resumeBreaks'), milliseconds, 'resumeBreaks')
    this._planScheduler()
  }

  // Time away that counts as a break during a pause leaves nothing to pick up from.
  startOverAfterPause () {
    this.pointToResumeFrom = null
  }

  // 'mini' or 'long' for the break the pause will pick up from; null when it starts over.
  get pausedBreakType () {
    return this.pointToResumeFrom?.breakType ?? null
  }

  resume () {
    this.scheduler.cancel()
    this.isPaused = false
    this.appExclusionsManager.reset()
    const pointToResumeFrom = this.pointToResumeFrom
    this.pointToResumeFrom = null
    if (pointToResumeFrom) {
      this._resumeFrom(pointToResumeFrom)
    } else {
      this.nextBreak()
    }
    if (this.pollersSuspended) {
      this.pollersSuspended = false
      if (this.settings.get('naturalBreaks')) this.naturalBreaksManager.start()
      if (this.settings.get('monitorDnd')) this.dndManager.start()
      this.appExclusionsManager.reinitialize(this.settings)
    }
  }

  // A showing break is kept as one due at once, so it shows again with its postpones.
  _currentPoint () {
    const breakType = this.plannedBreakType
    if (breakType === null) return null
    const plannedBreak = { breakType, cyclePlace: this._cyclePlace, keptBreak: this.breakReplacedBySkip }
    const { reference, func } = this.scheduler
    if (reference === 'finishMicrobreak' || reference === 'finishBreak') {
      const startEventName = reference === 'finishMicrobreak' ? 'startMicrobreak' : 'startBreak'
      const startArguments = this._startArgumentsShownAgain(plannedBreak.keptBreak)
      return { ...plannedBreak, reference: startEventName, func: () => this.emit(startEventName, startArguments), timeLeft: 0 }
    }
    return { ...plannedBreak, reference, func, timeLeft: Math.max(this.scheduler.timeLeft, 0) }
  }

  // A break started early keeps its mark when it shows again after a pause or a restart,
  // which its first showing already recorded.
  _startArgumentsShownAgain (keptBreak) {
    return keptBreak ? { startedEarly: true, shownAgain: true } : undefined
  }

  // Where the planned break sits in the Mini/Long cycle and the postpones it has used.
  get _cyclePlace () {
    return {
      breakNumber: this.breakNumber,
      postponesNumber: this.postponesNumber,
      postponesOfCurrentBreak: this.postponesOfCurrentBreak
    }
  }

  _restorePlannedBreak ({ cyclePlace, keptBreak }) {
    this.breakNumber = cyclePlace.breakNumber
    this.postponesNumber = cyclePlace.postponesNumber
    this.postponesOfCurrentBreak = cyclePlace.postponesOfCurrentBreak
    this.breakReplacedBySkip = keptBreak
  }

  _resumeFrom ({ cyclePlace, keptBreak, reference, func, timeLeft }) {
    this._restorePlannedBreak({ cyclePlace, keptBreak })
    this.scheduler = new Scheduler(func, Math.max(timeLeft, this._firstPollerAnswerMilliseconds), reference)
    this._planScheduler()
  }

  // Do Not Disturb and app exclusions restart with the pause's end and first check one
  // interval later; a break due sooner waits a second interval for that answer.
  get _firstPollerAnswerMilliseconds () {
    if (!this.pollersSuspended) return 0
    const checkIntervals = [0]
    if (this.settings.get('monitorDnd')) checkIntervals.push(this.settings.get('monitorDndCheckInterval'))
    if (this.settings.get('appExclusions').some(exclusion => exclusion.active)) {
      checkIntervals.push(this.settings.get('appExclusionsCheckInterval'))
    }
    return 2 * Math.max(...checkIntervals)
  }

  // While held, the current schedule and every one planned after it stop their timers
  // while their time left counts down; releasing starts the current one again.
  holdSchedules () {
    this.areSchedulesHeld = true
    if (this.scheduler) this.scheduler.hold()
  }

  releaseSchedules () {
    this.areSchedulesHeld = false
    this.correctScheduler()
  }

  _planScheduler () {
    this.scheduler.plan()
    if (this.areSchedulesHeld) this.scheduler.hold()
    this.emit('scheduleChanged')
  }

  // The schedule in clock times, for a restart to pick up from. A showing break is saved
  // as due at once; nextBreak is null while no break is planned. A pause's resume point is
  // saved as time left, which starts counting at the pause's end.
  savedSchedule () {
    const writtenAtMilliseconds = Date.now()
    const point = this._currentPoint()
    const nextBreak = point && {
      dueAt: new Date(writtenAtMilliseconds + this._millisecondsToBreakAt(point)).toISOString(),
      ...this._savedPlannedBreak(point)
    }
    let pause = null
    if (this.isPaused) {
      pause = {
        endsAt: new Date(writtenAtMilliseconds + this.scheduler.timeLeft).toISOString(),
        resumesFrom: this.pointToResumeFrom && {
          millisecondsLeft: this._millisecondsToBreakAt(this.pointToResumeFrom),
          ...this._savedPlannedBreak(this.pointToResumeFrom)
        }
      }
    }
    return { writtenAt: new Date(writtenAtMilliseconds).toISOString(), nextBreak, pause }
  }

  // Time left to the break itself, past its warning.
  _millisecondsToBreakAt ({ breakType, reference, timeLeft }) {
    const warningMilliseconds = reference.endsWith('Notification')
      ? this.settings.get(`${settingsPrefixOfBreakType[breakType]}NotificationInterval`)
      : 0
    return timeLeft + warningMilliseconds
  }

  _savedPlannedBreak ({ breakType, cyclePlace, keptBreak }) {
    return {
      breakType,
      cyclePlace,
      keptBreak: keptBreak && { ...keptBreak, dueAt: new Date(keptBreak.dueAt).toISOString() }
    }
  }

  // Plans what the restart rule decided. The kind of each break follows from its cycle
  // position, which the restart rule has checked against the saved kind.
  restoreSchedule ({ nextBreak, pause }) {
    if (pause) {
      this.pause(Math.max(pause.endsAt - Date.now(), 0))
      const resumesFrom = pause.resumesFrom
      if (resumesFrom) {
        const { millisecondsLeft, ...plannedBreak } = resumesFrom
        const startArguments = this._startArgumentsShownAgain(plannedBreak.keptBreak)
        const breakTimer = this._breakTimerIn(millisecondsLeft, settingsPrefixOfBreakType[plannedBreak.breakType], startArguments)
        this.pointToResumeFrom = { ...plannedBreak, ...breakTimer }
      }
    } else if (nextBreak) {
      this.scheduler?.cancel()
      this._restorePlannedBreak(nextBreak)
      this._planBreakIn(Math.max(nextBreak.dueAt - Date.now(), 0), this._startArgumentsShownAgain(nextBreak.keptBreak))
    } else {
      this.nextBreak()
    }
  }

  correctScheduler () {
    if (this.scheduler) this.scheduler.correct()
  }

  reset () {
    this.clear()
    this.resume()
  }

  // 'mini' or 'long' for the break scheduled or showing; null while paused or cleared.
  get plannedBreakType () {
    const reference = this.scheduler?.reference
    if (['startMicrobreakNotification', 'startMicrobreak', 'finishMicrobreak'].includes(reference)) return 'mini'
    if (['startBreakNotification', 'startBreak', 'finishBreak'].includes(reference)) return 'long'
    return null
  }

  get _scheduledBreakType () {
    return settingsPrefixAtCyclePosition(this.settings, this.breakNumber)
  }

  naturalBreaks (shouldUse) {
    if (shouldUse) {
      this.naturalBreaksManager.start()
    } else {
      this.naturalBreaksManager.stop()
    }
  }

  doNotDisturb (shouldUse) {
    if (shouldUse) {
      this.dndManager.start()
    } else {
      this.dndManager.stop()
      if (!this.isPaused && this.scheduler.reference === null) {
        this.reset()
      }
    }
  }

  get timeToNextBreak () {
    if (!this.scheduler) return null
    if (this.scheduler.reference === 'startMicrobreak' || this.scheduler.reference === 'startBreak') {
      return this.scheduler.timeLeft
    }
    if (this.scheduler.reference === 'startBreakNotification') {
      return this.scheduler.timeLeft + (this.settings.get('breakNotification')
        ? this.settings.get('breakNotificationInterval')
        : 0)
    }
    if (this.scheduler.reference === 'startMicrobreakNotification') {
      return this.scheduler.timeLeft + (this.settings.get('microbreakNotification')
        ? this.settings.get('microbreakNotificationInterval')
        : 0)
    }
    return null
  }

  get _progressInterval () {
    if (!this.scheduler) return null
    const { reference, delay } = this.scheduler

    if (reference === 'startMicrobreak' || reference === 'startBreak') {
      return delay
    }

    if (reference === 'startBreakNotification') {
      return delay + this.settings.get('breakNotificationInterval')
    }

    if (reference === 'startMicrobreakNotification') {
      return delay + this.settings.get('microbreakNotificationInterval')
    }

    return null
  }

  get progressPercentage () {
    const total = this._progressInterval
    const remaining = this.timeToNextBreak
    if (total === null || total <= 0 || remaining === null) return 0

    const progress = 1 - (remaining / total)
    return Math.max(0, Math.min(100, Math.round(progress * 100)))
  }
}

export default BreaksPlanner
