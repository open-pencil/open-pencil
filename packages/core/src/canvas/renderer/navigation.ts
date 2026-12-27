import type { NavigationPhase } from '#core/editor/types'

export function navigating(phase: NavigationPhase): boolean {
  return phase !== 'idle'
}
