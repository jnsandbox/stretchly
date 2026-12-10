// The settings prefix of each break kind: 'microbreakInterval', 'breakPostponeTime' and so on.
export const settingsPrefixOfBreakType = { mini: 'microbreak', long: 'break' }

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
