import { expect } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'node:os'
import { writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { readSavedSchedule, writeSavedSchedule } from '../app/utils/breakScheduleFile.js'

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
      nextBreak: { dueAt: '2026-12-10T08:10:00.000Z', breakType: 'long', breakNumber: 3, postponesNumber: 1, postponesOfCurrentBreak: 1 }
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
})
