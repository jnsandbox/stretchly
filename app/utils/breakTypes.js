// The settings prefix of each break kind: 'microbreakInterval', 'breakPostponeTime' and so on.
export const settingsPrefixOfBreakType = { mini: 'microbreak', long: 'break' }
export const breakTypeOfSettingsPrefix = { microbreak: 'mini', break: 'long' }

// The settings prefix of the break at a place in the mini/Long cycle under these settings;
// undefined when both kinds are switched off.
export function settingsPrefixAtCyclePosition (settings, breakNumber) {
  const shouldBreak = settings.get('break')
  const shouldMicrobreak = settings.get('microbreak')
  if (shouldBreak && shouldMicrobreak) {
    return breakNumber % (settings.get('breakInterval') + 1) !== 0 ? 'microbreak' : 'break'
  }
  if (shouldMicrobreak) return 'microbreak'
  if (shouldBreak) return 'break'
  return undefined
}

// The time from one break to the next. With Mini breaks off, a Long break takes the place
// of a whole cycle of Mini breaks.
export function intervalBetweenBreaks (settings) {
  const miniBreakInterval = settings.get('microbreakInterval')
  return settings.get('microbreak') ? miniBreakInterval : miniBreakInterval * (settings.get('breakInterval') + 1)
}

// The break planned first after a break ends: the first place in the mini/Long cycle, one
// interval later. Null when both kinds are switched off, so no break is planned.
export function firstBreakOfFreshCycle (settings) {
  const breakNumber = 1
  const settingsPrefix = settingsPrefixAtCyclePosition(settings, breakNumber)
  if (settingsPrefix === undefined) return null
  return { breakType: breakTypeOfSettingsPrefix[settingsPrefix], breakNumber, interval: intervalBetweenBreaks(settings) }
}
