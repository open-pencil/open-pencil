import { Chat } from '@ai-sdk/vue'
import type { ChatTransport, FinishReason, UIMessage } from 'ai'
import { ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'

import { acpAgentFor, AI_PROVIDERS } from '@open-pencil/core/constants'
import type { AIProviderID } from '@open-pencil/core/constants'
import { randomHex } from '@open-pencil/std/random'
import { messageStores } from '@open-pencil/vue/i18n'

import { agentOwnChoices, type AgentChoices } from '@/app/ai/agents/acp/options'
import type { AgentTurnUsage } from '@/app/ai/agents/acp/usage'
import type { HarnessAuth } from '@/app/ai/agents/pi/process'
import { readPiAccount } from '@/app/ai/agents/pi/settings'
import { agentWorkspace } from '@/app/ai/agents/setup/native'
import { AgentSetupError, assertAgentReady } from '@/app/ai/agents/setup/readiness'
import { noteReplyEnded } from '@/app/ai/chat/attention'
import { classifyAIChatError, type AIChatFailure } from '@/app/ai/chat/failure'
import { notifyPermissionWaiting, notifyReplyEnded } from '@/app/ai/chat/notifications'
import type { ChatQueue } from '@/app/ai/chat/queue'
import { systemPrompt } from '@/app/ai/chat/system-prompt'
import type { ChatChoices } from '@/app/ai/chat/thinking'
import { pendingApprovals } from '@/app/ai/chat/tool-calls/approval'
import { toolStepTitle } from '@/app/ai/chat/tool-calls/step'
import {
  createAIModelRuntime,
  designModelProfile,
  resolveModelConnectionAPIKey,
  type AIModelProfileId
} from '@/app/ai/models'
import { profileModelID, resolveLanguageModelID } from '@/app/ai/models/language-model'
import { cloudCreditRefusal } from '@/app/ai/providers/openpencil/failure'
import { OPENPENCIL_AI_PROVIDER } from '@/app/ai/providers/openpencil/provider'
import { forgetAgentChat, linkAgentChat } from '@/app/ai/reply/run'
import { settleMessage } from '@/app/ai/reply/settle'
import { harnessSkills } from '@/app/ai/skills/harness'
import { currentRun } from '@/app/ai/tools'
import { ACPChatTransport } from '@/app/ai/transports/acp'
import { HarnessChatTransport } from '@/app/ai/transports/pi'
import { createToolLoopTransport } from '@/app/ai/transports/tool-loop'
import { restAgents } from '@/app/automation/agents'
import { diagnosticErrorDetails } from '@/app/diagnostics'
import {
  recordChatCompleted,
  recordChatFailed,
  recordChatStopped,
  recordModelStepCompleted
} from '@/app/diagnostics/events'
import type { AIDiagnosticContext } from '@/app/diagnostics/events/ai'
import type { EditorStore } from '@/app/editor/active-store'
import { buildPiMCPServers, enabledMCPConnections } from '@/app/integrations/mcp'
import { createMCPToolSource, type MCPToolSource } from '@/app/integrations/mcp/tools'
import { trackUsage } from '@/app/telemetry'

import { createTraceStore } from './history/idb'
import type { AgentSessionLink } from './history/types'
import { updateMessage } from './metadata'
import { createRunRecorder } from './trace/recorder'

type ChatSessionOptions = {
  isConfigured: ComputedRef<boolean>
  isACPProvider: ComputedRef<boolean>
  isHarnessProvider: ComputedRef<boolean>
  providerID: Ref<AIProviderID>
  credentialsReady: Promise<void>
  /** The document this chat belongs to, whose tab it runs in whether shown or not. */
  store: EditorStore
  choices: ChatChoices
  queue: ChatQueue
  /**
   * Bumped by settings any chat's transport reads; `harness` only by what Pi reads when its
   * session starts, such as the skills.
   */
  revisions: { transport: Ref<number>; harness: Ref<number> }
}

/** The effort and modes of the profile a chat's agent session starts from. */
export interface AgentChoicesLink {
  /** The chat's own composer choices, which its session's offers and mode changes go to. */
  state: ChatChoices
  profileId: AIModelProfileId
  /** The effort and modes the next prompt runs on; absent ones keep the agent's. */
  wanted: () => AgentChoices
}

export async function createACPTransport(
  providerID: AIProviderID,
  store?: EditorStore,
  onUsage?: (usage: AgentTurnUsage) => void,
  agentSession?: AgentSessionLink,
  onAgentError?: (error: unknown) => void,
  model?: string,
  choices?: AgentChoicesLink
) {
  const agentDef = acpAgentFor(providerID)
  if (!agentDef) throw new Error(`Unknown ACP agent: ${providerID}`)

  // A folder of its own, not the home folder, whose project settings the agent would read.
  // Claude keeps its sessions per folder, so resuming one needs the same folder every time.
  return new ACPChatTransport({
    agentDef,
    cwd: await agentWorkspace(),
    store,
    onUsage,
    resume: agentSession?.resume ?? null,
    onSession:
      agentSession &&
      ((id) => agentSession.record(id === null ? null : { agent: agentDef.id, id })),
    onAgentError,
    model,
    choices: choices?.wanted,
    onChoices: (offered) => {
      if (!choices) return
      const { agentSessionChoices } = choices.state
      if (!offered) {
        agentSessionChoices.value = null
        return
      }
      const previous = agentSessionChoices.value
      const modelID = model ?? ''
      // The first report of a session: the options the chat left to the agent are its own values.
      const defaults =
        previous?.profileId === choices.profileId && previous.modelID === modelID
          ? previous.defaults
          : agentOwnChoices(offered, choices.wanted())
      agentSessionChoices.value = {
        profileId: choices.profileId,
        modelID,
        choices: offered,
        defaults
      }
    },
    // Approving a plan can move the agent off Plan mode; the chat follows while it runs that profile.
    onAgentChoices: (moved) => {
      if (choices && designModelProfile.value?.id === choices.profileId)
        choices.state.chooseAgentOptions(moved)
    }
  })
}

/**
 * A reply that ended unfinished is settled once its last edit landed, so it no longer reads as
 * running and the model learns which of its calls changed the document.
 */
async function settleEndedReply(
  chat: Chat<UIMessage>,
  store: EditorStore,
  messageId: string,
  stopped: boolean
): Promise<void> {
  const run = currentRun(store)
  await run.settled()
  updateMessage(chat, messageId, (message) =>
    settleMessage(message, { stopped, changed: (toolCallId) => run.changedCalls.has(toolCallId) })
  )
}

/** The agent or provider a chat runs on, as the composer names it. */
function providerName(id: AIProviderID): string {
  return acpAgentFor(id)?.name ?? AI_PROVIDERS.find((provider) => provider.id === id)?.name ?? id
}

export function createChatSessionManager({
  isConfigured,
  isACPProvider,
  isHarnessProvider,
  providerID,
  credentialsReady,
  store,
  choices,
  queue,
  revisions
}: ChatSessionOptions) {
  const failure = ref<AIChatFailure | null>(null)
  // Bumped by anything that changes the transport; a chat keeps the revision it was built from.
  let localRevision = 0
  const revision = () => `${revisions.transport.value}:${revisions.harness.value}:${localRevision}`
  /** What makes this chat out of date: Pi also reads what only its session start takes. */
  const builtFrom = (harness: boolean, at: string) => {
    if (harness) return at
    const [transport, , local] = at.split(':')
    return `${transport}:${local}`
  }
  let chatRevision = ''
  let chatIsHarness = false
  let chat: Chat<UIMessage> | null = null
  let acpTransportInstance: { destroy(): Promise<void> } | null = null
  let harnessTransportInstance: Pick<HarnessChatTransport, 'stop' | 'compact'> | null = null
  /** The id the Pi agent's MCP calls carry, which ties them to this chat's document. */
  let harnessChat: string | null = null
  // The built-in agent's sessions with outside MCP servers, closed with its transport.
  let mcpToolSource: MCPToolSource | null = null
  let overrideTransport: (() => ChatTransport<UIMessage>) | null = null
  let activeProviderError: unknown = null
  const runRecorder = createRunRecorder(createTraceStore())

  function captureProviderError(error: unknown): void {
    activeProviderError ??= error
  }

  // What an agent answered, for diagnostics only: the chat shows the agent's text, which can
  // quote the conversation, while a raw agent error keeps just its code.
  let activeAgentError: unknown = null
  function captureAgentError(error: unknown): void {
    activeAgentError ??= error
  }

  function handleChatFinish(
    context: AIDiagnosticContext,
    {
      finishReason,
      isAbort,
      isDisconnect,
      isError
    }: {
      finishReason?: FinishReason
      isAbort: boolean
      isDisconnect: boolean
      isError: boolean
    }
  ): void {
    if (isAbort) recordChatStopped(context)
    else if (!isDisconnect && !isError) {
      recordChatCompleted({ finishReason: finishReason ?? null }, context)
      trackUsage({ name: 'ai_reply_finished', provider: providerID.value })
    }
  }

  function clearFailure(): void {
    activeProviderError = null
    activeAgentError = null
    failure.value = null
  }

  function markTransportDirty() {
    localRevision++
  }

  async function destroyAgentTransports(): Promise<void> {
    const acp = acpTransportInstance
    const harness = harnessTransportInstance
    const mcpTools = mcpToolSource
    mcpToolSource = null
    if (harnessChat) forgetAgentChat(harnessChat)
    harnessChat = null
    acpTransportInstance = null
    harnessTransportInstance = null
    // The session that offered them ends; the next one reports its own.
    choices.agentSessionChoices.value = null
    const results = await Promise.allSettled([acp?.destroy(), harness?.stop(), mcpTools?.close()])
    const errors = results
      .filter((result) => result.status === 'rejected')
      .map((result) => result.reason)
    if (errors.length) throw new AggregateError(errors, 'Agent transport teardown failed')
  }

  /** `provider` is the one the chat chose, which a profile change while the agent starts keeps. */
  async function createActiveACPTransport(
    store: EditorStore,
    context: AIDiagnosticContext,
    provider: AIProviderID,
    agentSession?: AgentSessionLink
  ) {
    // Read before anything is awaited, so the model is the profile's the chat chose `provider`
    // from; a profile change while the agent starts moves neither.
    const starting = createAIModelRuntime('design')
    // Awaited below; a teardown that fails first must not leave its rejection unhandled.
    starting.catch(() => undefined)
    await destroyAgentTransports()
    await assertAgentReady('acp')
    const runtime = await starting
    const profileRuns = runtime?.kind === 'acp' && runtime.role.connection.providerID === provider
    const profileModel = profileRuns ? runtime.model : ''
    const profileId = profileRuns ? runtime.role.profile.id : null
    // An agent's turn counts as one step of the model it names, or of the agent itself.
    const transport = await createACPTransport(
      provider,
      store,
      ({ model, ...tokens }) =>
        recordModelStepCompleted({ provider, model: model ?? provider, ...tokens }, context),
      agentSession,
      captureAgentError,
      profileModel,
      // The profile's effort and modes, or the composer's, while the chat still runs that profile
      // on that model; another profile's or model's may not be ones this agent offers.
      profileId === null
        ? undefined
        : {
            state: choices,
            profileId,
            wanted: () => {
              const profile = designModelProfile.value
              const same = profile?.id === profileId && profileModelID(profile) === profileModel
              return same ? choices.chatAgentChoices.value : {}
            }
          }
    )
    acpTransportInstance = transport
    return transport
  }

  async function createActiveHarnessTransport(
    sessionId: string,
    context: AIDiagnosticContext,
    chat: string
  ) {
    await destroyAgentTransports()
    const runtime = await createAIModelRuntime('design')
    if (runtime?.kind !== 'harness') throw new Error('The Design agent is not configured for Pi')
    await assertAgentReady('pi')
    // A saved key is an AI Gateway key; without one, Pi uses the CLI's own sign-in.
    const apiKey = await resolveModelConnectionAPIKey(runtime.role.connection.id)
    const account = apiKey ? null : await readPiAccount()
    const model = runtime.model || account?.defaultModel || ''
    if (!apiKey && !account?.signedIn) throw new AgentSetupError('pi-sign-in')
    if (!model) throw new AgentSetupError('pi-model')
    const transport = new HarnessChatTransport(
      sessionId,
      {
        adapter: 'pi',
        sandbox: 'just-bash',
        model,
        settings: {
          ...(runtime.role.profile.thinkingLevel !== 'default' && {
            thinkingLevel: runtime.role.profile.thinkingLevel
          }),
          permissionMode: runtime.role.profile.harnessPermissionMode ?? 'allow-edits'
        },
        instructions: systemPrompt(),
        skills: await harnessSkills(),
        // Last, so nothing waits between reading the connections' sign-ins and handing them over.
        mcpServers: await buildPiMCPServers({ chat })
      },
      harnessAuth(apiKey, account?.agentDir),
      undefined,
      (usage) => recordModelStepCompleted({ provider: providerID.value, model, ...usage }, context)
    )
    harnessTransportInstance = transport
    harnessChat = chat
    linkAgentChat(store, chat)
    return transport as ChatTransport<UIMessage>
  }

  async function createTransport(store: EditorStore, diagnosticContext: AIDiagnosticContext) {
    if (overrideTransport) return overrideTransport()

    await destroyAgentTransports()

    const runtime = await createAIModelRuntime('design')
    if (runtime?.kind !== 'direct') {
      throw new Error('The Design model is not configured for direct API access')
    }
    const mcpTools = createMCPToolSource(
      () => enabledMCPConnections.value,
      undefined,
      diagnosticContext.sessionId
    )
    mcpToolSource = mcpTools
    return createToolLoopTransport({
      store,
      providerID: runtime.role.connection.providerID,
      model: runtime.model,
      effectiveModelID: resolveLanguageModelID({
        providerID: runtime.role.connection.providerID,
        modelID: runtime.role.profile.modelID,
        customModelID: runtime.role.profile.customModelID
      }),
      minReasoningEffort: runtime.minReasoningEffort,
      maxOutputTokens: runtime.role.profile.maxOutputTokens,
      thinkingLevel: () => choices.chatThinkingLevel.value,
      planMode: () => choices.planMode.value,
      onError: captureProviderError,
      diagnosticContext,
      recorder: runRecorder,
      yieldWhen: queue.hasSteeringMessage,
      externalTools: (signal) => mcpTools.tools(signal)
    })
  }

  async function ensureChat(
    initialMessages?: UIMessage[],
    sessionId = crypto.randomUUID(),
    agentSession?: AgentSessionLink
  ): Promise<Chat<UIMessage> | null> {
    await credentialsReady
    if (!isConfigured.value) return null

    if (!chat || builtFrom(chatIsHarness, revision()) !== chatRevision) {
      // Read before building: a change while the transport loads leaves this chat out of date.
      const startedAt = revision()
      const harness = isHarnessProvider.value && !isACPProvider.value
      const messages = initialMessages ?? chat?.messages
      const diagnosticContext: AIDiagnosticContext = { sessionId, runId: crypto.randomUUID() }
      // Failures belong to the provider this chat was created for, even if the profile changes.
      const chatProviderID = providerID.value
      let transport: ChatTransport<UIMessage>
      // An ACP or Pi chat's tool calls show as an agent of that kind (`src/app/automation/agents.ts`);
      // when a reply ends, that chat's agents rest, and an ACP chat's alone.
      let restAgentsOnFinish: (() => void) | null = null
      if (isACPProvider.value) {
        const acp = await createActiveACPTransport(
          store,
          diagnosticContext,
          chatProviderID,
          agentSession
        )
        transport = acp
        restAgentsOnFinish = () => {
          const chatId = acp.agentChat
          if (chatId) restAgents('acp', chatId)
        }
      } else if (isHarnessProvider.value) {
        const chat = randomHex(16)
        restAgentsOnFinish = () => restAgents('harness', chat)
        transport = await createActiveHarnessTransport(sessionId, diagnosticContext, chat)
      } else {
        transport = await createTransport(store, diagnosticContext)
      }
      const created: Chat<UIMessage> = new Chat<UIMessage>({
        transport: {
          sendMessages: (options) => {
            diagnosticContext.runId = crypto.randomUUID()
            return transport.sendMessages(options)
          },
          reconnectToStream: (options) => transport.reconnectToStream(options)
        },
        messages,
        onError: (error) => {
          const reportedError = activeProviderError ?? error
          const diagnosedError = activeAgentError ?? reportedError
          activeProviderError = null
          activeAgentError = null
          const signInOnly = AI_PROVIDERS.some(
            (provider) => provider.id === chatProviderID && provider.signInOnly
          )
          const classified = classifyAIChatError(reportedError, { signInOnly })
          const refusal =
            chatProviderID === OPENPENCIL_AI_PROVIDER ? cloudCreditRefusal(reportedError) : null
          failure.value = refusal
            ? {
                ...classified,
                reason: 'cloud-credits-exhausted',
                resetsAt: refusal.resetsAt ?? undefined
              }
            : classified
          const { errorName, errorCode, message, stack } = diagnosticErrorDetails(diagnosedError)
          recordChatFailed({ errorName, errorCode, message, stack }, diagnosticContext)
        },
        onFinish: (event) => {
          handleChatFinish(diagnosticContext, event)
          // The reply is over, however it ended; its agent rests instead of waiting it out.
          restAgentsOnFinish?.()
          if (event.isAbort || event.isDisconnect || event.isError) {
            void settleEndedReply(created, store, event.message.id, event.isAbort)
          }
          noteReplyEnded(store, event)
          // A reply stopped by the person, or cut off with its connection, ends unannounced.
          if (event.isAbort || event.isDisconnect) return
          const waiting = event.isError ? undefined : pendingApprovals(event.message)[0]
          if (waiting)
            notifyPermissionWaiting(
              store,
              providerName(chatProviderID),
              toolStepTitle(waiting, messageStores['ai/steps'].get())
            )
          else
            void notifyReplyEnded(
              store,
              providerName(chatProviderID),
              event.isError ? null : event.message
            )
        }
      })
      chat = created
      chatIsHarness = harness
      chatRevision = builtFrom(harness, startedAt)
    }
    return chat
  }

  async function resetChat() {
    await destroyAgentTransports()
    failure.value = null
    chat = null
  }

  function setOverrideTransport(factory: (() => ChatTransport<UIMessage>) | null) {
    overrideTransport = factory
    markTransportDirty()
  }

  /** Asks the chat's agent to compact its own context; false when it has none to compact yet. */
  async function compactAgent(instructions?: string): Promise<boolean> {
    return (await harnessTransportInstance?.compact(instructions)) ?? false
  }

  return {
    ensureChat,
    resetChat,
    markTransportDirty,
    setOverrideTransport,
    compactAgent,
    failure,
    clearFailure
  }
}

/** How the harness signs in: with the provider's API key, or else with Pi's own folder. */
function harnessAuth(apiKey: string | null | undefined, agentDir: string | undefined): HarnessAuth {
  if (apiKey) return { apiKey }
  return agentDir ? { agentDir } : {}
}
