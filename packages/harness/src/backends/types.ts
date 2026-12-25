import type {
  HarnessAdapterID,
  HarnessProviderCapability,
  HarnessSessionConfiguration,
  HarnessTurnEvent,
  JSONValue
} from '../protocol'

export type HarnessResumeState = {
  type: 'resume-session'
  harnessId: string
  specificationVersion: 'harness-v1'
  data: JSONValue
  continueFrom?: JSONValue
}

export interface BackendSession {
  readonly sessionId: string
  readonly isResume: boolean
  runTurn(prompt: string, signal?: AbortSignal): AsyncIterable<BackendEvent>
  /** Asks the agent to compact its context; the summary arrives on its next or active turn. */
  compact(instructions?: string): Promise<void>
  stop(): Promise<HarnessResumeState>
  destroy(): Promise<void>
}

/** What a backend yields during a turn, which the sidecar sends on as it is. */
export type BackendEvent = HarnessTurnEvent

export interface HarnessBackend {
  readonly id: HarnessAdapterID
  readonly capabilities: HarnessProviderCapability
  createSession(options: {
    sessionId: string
    resumeState?: HarnessResumeState
    configuration?: HarnessSessionConfiguration
    signal?: AbortSignal
  }): Promise<BackendSession>
}
