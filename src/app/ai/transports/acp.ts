import {
  methods,
  PROTOCOL_VERSION,
  type SessionNotification,
  type SessionUpdate
} from '@agentclientprotocol/sdk/unstable'
import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai'
import { isEmptyObject } from 'es-toolkit'
import * as v from 'valibot'

import type { ACPAgentDef } from '@open-pencil/core/constants'

import { setAgentCommands } from '@/app/ai/agents/acp/commands'
import {
  connectAgent,
  HOST_AGENT_LAUNCH,
  type AgentConnection,
  type AgentLaunch
} from '@/app/ai/agents/acp/connection'
import { createUpdateMapper } from '@/app/ai/agents/acp/events'
import {
  AGENT_CHOICE_CATEGORIES,
  choicesMoved,
  choicesKept,
  isModeRefusal,
  sessionChoices,
  sessionOptionRequests,
  shownChoices,
  type AgentChoices,
  type AgentModelChoices,
  type SessionChoices
} from '@/app/ai/agents/acp/options'
import { permissionNotifier } from '@/app/ai/agents/acp/permission'
import { leavesPlanMode, proposedPlan, type AgentPlan } from '@/app/ai/agents/acp/plan'
import {
  AgentSessionResumeError,
  AgentSessionRetryError,
  acpErrorMessage,
  formatConnectionError,
  isMissingCommandError,
  openAgentSession,
  sessionRequests
} from '@/app/ai/agents/acp/session'
import { noteSubagents } from '@/app/ai/agents/acp/subagents'
import { linkOwnTools, stopWhenLinked, toolsUnreachableError } from '@/app/ai/agents/acp/tools'
import { createSubagentTranscripts } from '@/app/ai/agents/acp/transcripts'
import { agentTurnUsage, type AgentTurnUsage } from '@/app/ai/agents/acp/usage'
import type { AgentChild } from '@/app/ai/agents/process'
import { agentAccounts } from '@/app/ai/agents/setup/accounts'
import { AgentNotInstalledError } from '@/app/ai/agents/setup/readiness'
import { notePermission } from '@/app/ai/chat/attention'
import { notifyPermissionWaiting } from '@/app/ai/chat/notifications'
import { systemPrompt } from '@/app/ai/chat/system-prompt'
import { endRun, forgetAgentChat, startAgentRun } from '@/app/ai/reply/run'
import { subagentAgent } from '@/app/automation/agents'
import { getMCPClientToken } from '@/app/automation/mcp/client-token'
import { describeDiagnosticError, recordACPTransportFailure } from '@/app/diagnostics'
import type { EditorStore } from '@/app/editor/active-store'

/** What starting an agent reaches outside the transport, which tests replace. */
export interface ACPStartup extends AgentLaunch {
  /** The token the agent reaches OpenPencil's MCP server with. */
  toolsToken: typeof getMCPClientToken
  linkTools: typeof linkOwnTools
}

const DEFAULT_STARTUP: ACPStartup = {
  ...HOST_AGENT_LAUNCH,
  toolsToken: getMCPClientToken,
  linkTools: linkOwnTools
}

/**
 * Updates that belong to a turn the agent took, after which it can continue the session even if
 * the turn is cut off. Claude Code and Codex cannot resume a session that never took a prompt, and
 * both send command, usage, and session info updates before they take one.
 */
const TURN_UPDATES: ReadonlySet<SessionUpdate['sessionUpdate']> = new Set([
  'user_message_chunk',
  'agent_message_chunk',
  'agent_thought_chunk',
  'tool_call',
  'tool_call_update',
  'plan'
])

interface ACPSession {
  connection: AgentConnection
  sessionId: string
  /** The id the agent's tool calls carry, which ties them to this chat's replies. */
  chat: string
  child: AgentChild
  onUpdate: ((params: SessionNotification) => void) | null
  dead: boolean
  /** The model the agent says it uses, once it has said; Codex names it, Claude in its usage. */
  model: string | null
  /** What the session offers to choose besides its model, on that model, and what it runs on. */
  choices: SessionChoices
  /** Whether the agent continued a saved session, which already holds the instructions. */
  resumed: boolean
  /** The plan the agent last put to the person in this turn, until it leaves Plan mode. */
  plan?: AgentPlan
  /** Approved plans still being written, which a turn that ends normally waits for. */
  planWrites: Set<Promise<void>>
}

const usageMetaSchema = v.object({ '_claude/model': v.string() })

function startupError(
  error: unknown,
  agentDef: ACPAgentDef,
  onAgentError: ((error: unknown) => void) | null
): Error {
  // Diagnostics record what the agent answered, not the conversation's reading of it.
  const original =
    (error instanceof AgentSessionResumeError || error instanceof AgentSessionRetryError) &&
    error.cause !== undefined
      ? error.cause
      : error
  recordACPTransportFailure({ operation: 'start', ...describeDiagnosticError(original) })
  onAgentError?.(original)
  return new Error(formatConnectionError(error, agentDef), { cause: error })
}

export class ACPChatTransport implements ChatTransport<UIMessage> {
  private session: ACPSession | null = null
  private agentDef: ACPAgentDef
  private cwd: string
  private sentContext = false
  /**
   * The Design prompt as it was when the chat started. A replacement session, after the agent
   * restarted without resuming, gets this one too: a change in Settings applies to the next chat.
   */
  private readonly designPrompt = systemPrompt()
  private destroying = false
  /** The agent while it starts, before it becomes the session, so destroying can stop it. */
  private starting: AgentChild | null = null

  /** The chat's document, where each reply's run records the edits the agent makes in it. */
  private store: EditorStore | null
  private onUsage: ((usage: AgentTurnUsage) => void) | null
  /** The agent session the next start continues: a saved chat's, then the one a turn ran in. */
  private resume: string | null
  private onSession: ((sessionId: string | null) => void) | null
  private onAgentError: ((error: unknown) => void) | null
  private startup: ACPStartup
  private model: string
  private choices: () => AgentChoices
  private onChoices: ((choices: AgentModelChoices | null) => void) | null
  private onAgentChoices: ((choices: AgentChoices, plan?: AgentPlan) => Promise<void> | void) | null
  /** Ends the permission requests of the turn now running, which a stopped turn leaves behind. */
  private startTimeoutMs: number | undefined

  constructor(options: {
    agentDef: ACPAgentDef
    cwd?: string
    store?: EditorStore
    /** Told each turn's tokens, which the Usage settings count with the chat's other models. */
    onUsage?: (usage: AgentTurnUsage) => void
    /** A saved chat's agent session, which the agent continues when it resumes sessions. */
    resume?: string | null
    /**
     * Told the agent's session once a prompt went to it, so the chat can be continued later,
     * and null when the saved session can no longer be continued.
     */
    onSession?: (sessionId: string | null) => void
    /**
     * Told what the agent answered when its start or a prompt failed. The chat shows the agent's
     * text, which can quote the conversation, so diagnostics record this instead.
     */
    onAgentError?: (error: unknown) => void
    /** The model the chat's profile names, which each session is put on; empty keeps the agent's. */
    model?: string
    /**
     * The effort, mode, and other options the next prompt runs on, by the agent's own values,
     * read before each prompt so a change in the composer applies to the next message; absent
     * ones keep the agent's.
     */
    choices?: () => AgentChoices
    /** Told what the session offers to choose whenever it changes, and null once it ends. */
    onChoices?: (choices: AgentModelChoices | null) => void
    /**
     * Told the values the agent moved to on its own, as approving a plan leaves Plan mode, and
     * then the plan the person approved.
     */
    onAgentChoices?: (choices: AgentChoices, plan?: AgentPlan) => Promise<void> | void
    startup?: ACPStartup
    startTimeoutMs?: number
  }) {
    this.agentDef = options.agentDef
    this.cwd = options.cwd ?? '.'
    this.store = options.store ?? null
    this.onUsage = options.onUsage ?? null
    this.resume = options.resume ?? null
    this.onSession = options.onSession ?? null
    this.onAgentError = options.onAgentError ?? null
    this.startup = options.startup ?? DEFAULT_STARTUP
    this.model = options.model ?? ''
    this.choices = options.choices ?? (() => ({}))
    this.onChoices = options.onChoices ?? null
    this.onAgentChoices = options.onAgentChoices ?? null
    this.startTimeoutMs = options.startTimeoutMs
  }

  async sendMessages({
    messages,
    abortSignal
  }: Parameters<ChatTransport<UIMessage>['sendMessages']>[0]): Promise<
    ReadableStream<UIMessageChunk>
  > {
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')
    const text =
      lastUserMessage?.parts
        .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
        .map((p) => p.text)
        .join('\n') ?? ''

    if (this.session?.dead) {
      this.session = null
    }

    if (!this.session) {
      const started = await this.spawnAgent(abortSignal)
      // Destroyed between startup and here: the agent is still `starting`, so stop it.
      if (this.destroying) {
        await started.child.kill().catch(() => undefined)
        throw new Error('The chat closed while its agent was starting.')
      }
      this.session = started
      this.starting = null
      this.sentContext = started.resumed
    } else {
      await this.applyChoices(this.session, abortSignal)
    }

    const carriesContext = !this.sentContext
    const promptText = carriesContext ? `${this.designPrompt}\n\n${text}` : text
    this.sentContext = true

    const { connection, sessionId } = this.session
    const session = this.session

    /** Ends the turn when the chat stops reading before it ends. */
    let cancelTurn: (() => void) | null = null
    return new ReadableStream<UIMessageChunk>({
      cancel: () => cancelTurn?.(),
      start: (controller) => {
        const mapper = createUpdateMapper(`turn-${Date.now()}`)
        // Once the reader cancelled the stream, nothing more may go into it.
        let cancelled = false
        const push = (chunk: UIMessageChunk) => {
          if (!cancelled) controller.enqueue(chunk)
        }
        const subagents = createSubagentTranscripts(
          push,
          // The agent each subagent shows as in this chat's document.
          (subagent) => (this.store ? subagentAgent(this.store, subagent) : null)
        )
        let closed = false
        // The reply's run collects the edits the agent's calls make in the chat's document.
        const store = this.store
        const run = store ? startAgentRun(store, session.chat) : null

        function finish(reason: 'stop' | 'other' | 'error', errorText?: string) {
          if (closed) return
          closed = true
          session.onUpdate = null
          // A plan belongs to its turn; one approved as it ends is written before the run closes,
          // unless Stop ended it.
          session.plan = undefined
          const writes = [...session.planWrites]
          session.planWrites.clear()
          const end = () => store && run && endRun(store, run)
          if (reason === 'stop') end()
          else void Promise.allSettled(writes).then(end)
          // The subagents' transcripts reach the chat in full before the reply closes.
          void subagents.end().finally(() => {
            if (cancelled) return
            if (errorText) push({ type: 'error', errorText })
            for (const chunk of mapper.end()) push(chunk)
            push({ type: 'finish-step' })
            push({ type: 'finish', finishReason: reason })
            controller.close()
          })
        }

        /** Ends the agent's turn, as Stop does and the reader going away first does too. */
        const stopTurn = () => {
          if (closed) return
          void connection.agent.notify(methods.agent.session.cancel, { sessionId })
          finish('stop')
        }
        // Also after a Stop, whose last chunks wait for the subagents and would come too late.
        cancelTurn = () => {
          cancelled = true
          stopTurn()
        }

        session.onUpdate = (params) => {
          if (closed) return
          const { update } = params
          // A subagent's own subagents are described on its session, as the agent's are on the chat's.
          if (update.sessionUpdate === 'subagent_update') subagents.describe(update)
          if (params.sessionId !== sessionId) {
            subagents.update(params.sessionId, update)
            return
          }
          if (TURN_UPDATES.has(update.sessionUpdate)) this.recordSession(sessionId)
          for (const chunk of mapper.map(update)) push(chunk)
        }

        abortSignal?.addEventListener('abort', stopTurn)

        push({ type: 'start' })
        push({ type: 'start-step' })

        // Stopped while the agent started and reached its tools: the abort event already fired.
        if (abortSignal?.aborted) {
          // The instructions went out with nothing, so the next message carries them.
          if (carriesContext) this.sentContext = false
          finish('stop')
          return
        }

        connection.agent
          .request(methods.agent.session.prompt, {
            sessionId,
            prompt: [{ type: 'text', text: promptText }]
          })
          // The prompt answers once the agent's turn is over; nothing else ends the reply.
          .then((result) => {
            this.recordSession(sessionId)
            if (result.usage) this.onUsage?.(agentTurnUsage(result.usage, session.model))
            finish(result.stopReason === 'end_turn' ? 'stop' : 'other')
            return undefined
          })
          .catch((e) => {
            recordACPTransportFailure({
              operation: 'message',
              ...describeDiagnosticError(e)
            })
            this.onAgentError?.(e)
            finish('error', formatConnectionError(e, this.agentDef))
          })
      }
    })
  }

  /** Keeps the session that took a prompt, which the agent continues when it starts again. */
  private recordSession(sessionId: string): void {
    if (!this.agentDef.resumesSessions || this.resume === sessionId) return
    this.resume = sessionId
    this.onSession?.(sessionId)
  }

  async reconnectToStream(): Promise<ReadableStream<UIMessageChunk> | null> {
    return null
  }

  /** The id this chat's agent's MCP session and tool calls carry; null before the agent starts. */
  get agentChat(): string | null {
    return this.session?.chat ?? null
  }

  /** Records the session's choices for the composer, and tells the chat what the agent moved. */
  private noteChoices(session: ACPSession, choices: SessionChoices): void {
    const moved = choicesMoved(session.choices, choices)
    const approved = leavesPlanMode(this.agentDef.id, session.choices, moved) ? session.plan : null
    if (approved) session.plan = undefined
    session.choices = choices
    this.onChoices?.(shownChoices(choices))
    if (isEmptyObject(moved)) return
    const write = this.onAgentChoices?.(moved, approved ?? undefined)
    if (write) session.planWrites.add(write)
  }

  /**
   * Puts a running session on the effort and modes the chat now names, as after a change in the
   * composer. A session opens on them already; an option the session does not offer is left out.
   */
  private async applyChoices(session: ACPSession, signal?: AbortSignal): Promise<void> {
    const wanted = this.choices()
    for (const category of AGENT_CHOICE_CATEGORIES) {
      const value = wanted[category]
      const choice = session.choices[category]
      if (!value || !choice || choice.current === value) continue
      const request = sessionOptionRequests(session.connection.agent).setConfigOption({
        sessionId: session.sessionId,
        configId: choice.configId,
        value
      })
      // Unknown until the agent answers, which it may do after a Stop: the next send asks again.
      const unknown = { ...choice, current: '' }
      session.choices[category] = unknown
      request
        .then((offered) => {
          if (this.session === session) this.noteChoices(session, sessionChoices(offered))
          return undefined
        })
        // The turn's own wait reports a refusal.
        .catch(() => undefined)
      try {
        await session.connection.forTurn(request, signal)
      } catch (error) {
        // A Stop while the person is asked takes the question off the desktop app's window.
        const { sessionId } = session
        if (signal?.aborted)
          void session.connection.agent.notify(methods.agent.session.cancel, { sessionId })
        if (!isModeRefusal(error)) throw error
        // Kept asking: the turn goes on in the mode it had, or one the agent reported meanwhile,
        // which the composer shows.
        const kept = session.choices[category] === unknown ? choice : session.choices[category]
        session.choices[category] = kept
        if (kept.current) void this.onAgentChoices?.({ [category]: kept.current })
      }
    }
  }

  async destroy(): Promise<void> {
    this.destroying = true
    const starting = this.starting
    this.starting = null
    await starting?.kill().catch(() => undefined)
    if (this.session) {
      forgetAgentChat(this.session.chat)
      await this.session.child.kill()
      this.session = null
    }
    this.onChoices?.(null)
  }

  /**
   * Starts the agent and its session. Stop ends the startup at any step, and each step must answer
   * within the deadline; either way the agent stops and never gets the message.
   */
  private async spawnAgent(abortSignal?: AbortSignal): Promise<ACPSession> {
    let onUpdate: ACPSession['onUpdate'] = null
    // Set once the session exists; the client reads it to record the model the agent names.
    let sessionRef: ACPSession | null = null
    // The session's options once it opened, as later updates change them before it is ready.
    let openedChoices: SessionChoices | undefined
    const agentId = this.agentDef.id
    const { agentDef, store } = this
    const permissionNotices = permissionNotifier(
      store ? (title) => notifyPermissionWaiting(store, agentDef.name, title) : null
    )
    let connection: AgentConnection
    try {
      connection = await connectAgent(agentDef, {
        signal: abortSignal,
        timeoutMs: this.startTimeoutMs,
        stopMessage: 'The reply was stopped while the agent was starting.',
        launch: this.startup,
        stopping: () => this.destroying,
        onExit: () => {
          if (!this.session) return
          this.session.dead = true
          this.session = null
          this.onChoices?.(null)
        },
        // Kept until the agent becomes the session, so destroying can stop it while it starts.
        onProcess: (process) => {
          this.starting = process
        },
        onPermission: (notice) => {
          // The document's tab shows that its agent waits; the notification follows if it waits on.
          if (store) notePermission(store, notice)
          permissionNotices(notice)
        },
        onSessionUpdate: (params) => {
          const { update } = params
          // The agent's MCP calls name only their own id; its updates say which subagent made them.
          if (sessionRef) noteSubagents(sessionRef.chat, sessionRef.sessionId, params)
          // A subagent works in a session of its own: the reply keeps it as the subagent's transcript.
          if (sessionRef && params.sessionId !== sessionRef.sessionId) {
            onUpdate?.(params)
            return
          }
          // Claude's adapter names its model only in its usage updates.
          if (update.sessionUpdate === 'usage_update') {
            const meta = v.safeParse(usageMetaSchema, update._meta)
            if (meta.success && sessionRef) sessionRef.model = meta.output['_claude/model']
          }
          // Only a turn that is running can put a plan to the person.
          const plan = proposedPlan(update)
          if (plan && sessionRef?.onUpdate) sessionRef.plan = plan
          if (update.sessionUpdate === 'available_commands_update') {
            setAgentCommands(agentId, update.availableCommands)
          }
          // The agent changed its options itself, as when its model changed what it offers.
          if (update.sessionUpdate === 'config_option_update') {
            const choices = sessionChoices(update)
            if (sessionRef) this.noteChoices(sessionRef, choices)
            else if (openedChoices) openedChoices = choices
          }
          onUpdate?.(params)
        },
        onAuthStatus: (status) => agentAccounts.report(agentId, status)
      })
    } catch (e) {
      recordACPTransportFailure({ operation: 'start', ...describeDiagnosticError(e) })
      if (e instanceof AgentNotInstalledError) throw e
      const message = acpErrorMessage(e)
      if (isMissingCommandError(message)) throw new AgentNotInstalledError(this.agentDef)
      throw new Error(formatConnectionError(e, this.agentDef), { cause: e })
    }
    const { child } = connection
    // Each startup request must answer within the deadline, and ends when the agent exits.
    const untilStopped = <T>(request: Promise<T>): Promise<T> => connection.bounded(request)
    // What startup opened so far, which a failed step closes along with the agent.
    let release: (() => void) | null = null
    const abandon = async (reason: Error): Promise<never> => {
      release?.()
      await child.kill().catch(() => undefined)
      throw reason
    }
    /** One startup step: when it fails or never answers, the agent stops and never gets a prompt. */
    const step = async <T>(request: Promise<T>, failed?: (error: unknown) => void): Promise<T> => {
      try {
        return await untilStopped(request)
      } catch (e) {
        failed?.(e)
        return abandon(startupError(e, this.agentDef, this.onAgentError))
      }
    }

    const toolsToken = await step(this.startup.toolsToken())
    const initialized = await step(
      connection.agent.request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        // Agents that run subagents then report each one's work in a session of its own.
        clientCapabilities: { subagents: {} }
      })
    )

    // The agent must reach OpenPencil's tools before it gets a prompt. An outside MCP connection
    // whose credential cannot be read fails here.
    const linking = this.startup.linkTools(toolsToken, {
      defersTools: this.agentDef.defersMCPTools === true
    })
    release = () => stopWhenLinked(linking)
    const tools = await step(linking)
    release = () => tools.stop()
    onUpdate = ({ update }) => tools.noteUpdate(update)

    const opened = await step(
      openAgentSession(sessionRequests(connection.agent), this.agentDef, initialized, {
        cwd: this.cwd,
        mcpServers: tools.mcpServers,
        resume: this.resume,
        model: this.model,
        choices: this.choices()
      }),
      (e) => {
        // The saved conversation goes back to read-only; this chat keeps failing, never starting anew.
        if (e instanceof AgentSessionResumeError) this.onSession?.(null)
      }
    )

    openedChoices = opened.choices
    const outcome = await step(tools.outcome())
    // Destroyed while starting, as when the chat closes: the agent must not get a prompt.
    if (this.destroying) await abandon(new Error('The chat closed while its agent was starting.'))
    if (outcome.connected === false) {
      const error = toolsUnreachableError(this.agentDef, outcome.reason)
      recordACPTransportFailure({ operation: 'start', ...describeDiagnosticError(error) })
      await abandon(error)
    }
    onUpdate = null

    const session: ACPSession = {
      connection,
      sessionId: opened.sessionId,
      chat: tools.chat,
      child,
      dead: false,
      model: opened.model,
      choices: opened.choices,
      resumed: opened.resumed,
      planWrites: new Set(),
      get onUpdate() {
        return onUpdate
      },
      set onUpdate(fn) {
        onUpdate = fn
      }
    }

    sessionRef = session
    // Kept asking, or opened asking; a change reported during the tools check comes after it.
    const kept = choicesKept(this.choices(), opened.choices)
    if (!isEmptyObject(kept)) void this.onAgentChoices?.(kept)
    this.noteChoices(session, openedChoices)
    return session
  }
}
