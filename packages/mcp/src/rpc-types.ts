import type { AutomationTurn } from '@open-pencil/collab/automation'

export type PendingRequest = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
  /** Times the call's wait for its turn, once the app says it queued, or its run, once it started. */
  turn?: (turn: AutomationTurn['type']) => void
}
