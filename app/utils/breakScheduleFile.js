import { readFileSync, renameSync, writeFileSync } from 'node:fs'

// The saved schedule, or null when the file is missing or unreadable; the restart rule
// then starts a full interval.
export function readSavedSchedule (filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

// Written beside the file and renamed over it, so a crash mid-write leaves the last
// whole schedule in place.
export function writeSavedSchedule (filePath, schedule) {
  const partialFilePath = `${filePath}.partial`
  writeFileSync(partialFilePath, JSON.stringify(schedule, null, 2) + '\n')
  renameSync(partialFilePath, filePath)
}

const saveIntervalMilliseconds = 60 * 1000

// Saves on every change and once a minute, so after a crash the last write dates when
// Stretchly closed within a minute. The returned stop saves once more and then no more,
// so windows closing on the way out change nothing.
export function keepScheduleSaved ({ breakPlanner, filePath, onError }) {
  const save = () => {
    try {
      writeSavedSchedule(filePath, breakPlanner.savedSchedule())
    } catch (error) {
      onError(error)
    }
  }
  breakPlanner.on('scheduleChanged', save)
  let saveTimer = setInterval(save, saveIntervalMilliseconds)
  save()
  return function stopSaving () {
    if (saveTimer === null) return
    save()
    breakPlanner.off('scheduleChanged', save)
    clearInterval(saveTimer)
    saveTimer = null
  }
}
