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
