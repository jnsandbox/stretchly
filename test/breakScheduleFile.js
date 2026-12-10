import { vi, expect } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'node:os'
import { writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import Store from 'electron-store'
import BreaksPlanner from '../app/breaksPlanner'
import defaultSettings from '../app/utils/defaultSettings'
import { keepScheduleSaved, readSavedSchedule, writeSavedSchedule } from '../app/utils/breakScheduleFile.js'

describe('break schedule file', () => {
  let folder = null
  let filePath = null

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'stretchly-break-schedule-'))
    filePath = join(folder, 'break-schedule.json')
  })

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true })
  })

  it('reads back the schedule it wrote', () => {
    const schedule = {
      writtenAt: '2026-12-10T08:00:00.000Z',
      nextBreak: { dueAt: '2026-12-10T08:10:00.000Z', breakType: 'long', cyclePlace: { breakNumber: 3, postponesNumber: 1, postponesOfCurrentBreak: 1 }, keptBreak: null },
      pause: null
    }
    writeSavedSchedule(filePath, schedule)
    expect(readSavedSchedule(filePath)).toEqual(schedule)
  })

  it('reads no schedule when the file is missing', () => {
    expect(readSavedSchedule(filePath)).toBe(null)
  })

  it('reads no schedule when the file is not JSON', () => {
    writeFileSync(filePath, '{"writtenAt": "2026-12-10T08:0')
    expect(readSavedSchedule(filePath)).toBe(null)
  })

  describe('while Stretchly runs', () => {
    const oneMinute = 60 * 1000
    let breaksPlanner = null
    let stopSaving = null

    beforeEach(() => {
      vi.useFakeTimers()
      const settings = new Store({ cwd: folder, name: 'settings', defaults: defaultSettings })
      settings.set('naturalBreaks', false)
      settings.set('monitorDnd', false)
      breaksPlanner = new BreaksPlanner(settings)
      breaksPlanner.nextBreak()
      stopSaving = keepScheduleSaved({ breakPlanner: breaksPlanner, filePath, onError: () => {} })
    })

    afterEach(() => {
      stopSaving()
      breaksPlanner.clear()
      vi.useRealTimers()
    })

    it('saves the schedule as soon as it starts', () => {
      expect(Date.parse(readSavedSchedule(filePath).writtenAt)).toBe(Date.now())
    })

    it('saves the schedule once a minute, so the last save dates a crash', () => {
      vi.advanceTimersByTime(oneMinute - 1)
      expect(Date.parse(readSavedSchedule(filePath).writtenAt)).toBe(Date.now() - oneMinute + 1)
      vi.advanceTimersByTime(1)
      expect(Date.parse(readSavedSchedule(filePath).writtenAt)).toBe(Date.now())
    })

    it('saves the schedule when it changes', () => {
      breaksPlanner.postponeCurrentBreak()
      expect(readSavedSchedule(filePath).nextBreak.cyclePlace.postponesNumber).toBe(1)
    })

    it('saves once more on stopping and then no more', () => {
      vi.advanceTimersByTime(oneMinute / 2)
      stopSaving()
      expect(Date.parse(readSavedSchedule(filePath).writtenAt)).toBe(Date.now())
      breaksPlanner.postponeCurrentBreak()
      vi.advanceTimersByTime(2 * oneMinute)
      expect(readSavedSchedule(filePath).nextBreak.cyclePlace.postponesNumber).toBe(0)
    })
  })
})
