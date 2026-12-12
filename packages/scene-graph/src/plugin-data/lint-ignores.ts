import type { LintIgnore } from '../types'

export function lintIgnoreKey({ nodeId, ruleId }: LintIgnore): string {
  return JSON.stringify([ruleId, nodeId])
}
