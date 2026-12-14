import { useEventListener } from '@vueuse/core'
import {
  createUIMessageStream,
  DirectChatTransport,
  InvalidToolInputError,
  stepCountIs,
  ToolLoopAgent
} from 'ai'
import type { ChatTransport, LanguageModel, ToolExecutionOptions, ToolSet, UIMessage } from 'ai'
import { compact, isEmptyObject, toMerged } from 'es-toolkit'

import type { AIProviderID, ReasoningEffort } from '@open-pencil/core/constants'

import type { ContextLimits } from '@/app/ai/chat/compaction/limits'
import { messagesSinceCompaction } from '@/app/ai/chat/compaction/marker'
import { createStepCompaction } from '@/app/ai/chat/compaction/steps'
import { resumableTransport } from '@/app/ai/chat/history/continuation'
import { plainMessages } from '@/app/ai/chat/history/messages'
import type { ReplyUsage } from '@/app/ai/chat/metadata'
import {
  isPlanTool,
  offeredWhilePlanning,
  PLAN_MODE_PROMPT,
  PLAN_REPLY_METADATA
} from '@/app/ai/chat/plan/mode'
import { maxAgentSteps } from '@/app/ai/chat/preferences'
import { systemPrompt } from '@/app/ai/chat/system-prompt'
import type { RunRecorder, RunRecording } from '@/app/ai/chat/trace/recorder'
import { promptCachingOptions } from '@/app/ai/models/caching'
import { reasoningCallSettings, type AIProviderOptions } from '@/app/ai/models/reasoning/settings'
import type { ThinkingLevel } from '@/app/ai/models/types'
import { PREVIEW_TOOLS } from '@/app/ai/preview/input'
import { createRunPreview } from '@/app/ai/preview/run'
import { conversationHeaders } from '@/app/ai/providers/opencode/session'
import { providerTakesWebPImages } from '@/app/ai/providers/tool-images'
import { skillCatalog } from '@/app/ai/skills/catalog'
import { appSkillLibrary, type SkillLibrary } from '@/app/ai/skills/library'
import { createSkillTools, SKILL_TOOL_NAMES } from '@/app/ai/skills/tools'
import {
  createAITools,
  currentRun,
  endRun,
  recordStep,
  startRun,
  type AITools
} from '@/app/ai/tools'
import { aiToolDefinitions, enabledAIToolDefinitions } from '@/app/ai/tools/catalog'
import { encodeWebPModelImage } from '@/app/ai/tools/model-image'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { recordModelStepCompleted } from '@/app/diagnostics/events'
import type { AIDiagnosticContext } from '@/app/diagnostics/events/ai'
import type { getActiveEditorStore } from '@/app/editor/active-store'
import { MCPToolError } from '@/app/integrations/mcp/tools'

type EditorStore = ReturnType<typeof getActiveEditorStore>

export type ToolLoopTransportOptions = {
  store: EditorStore
  providerID: AIProviderID
  model: LanguageModel
  effectiveModelID: string
  minReasoningEffort?: ReasoningEffort
  maxOutputTokens: number
  /** Read per request, so the composer's level applies to the next message. */
  thinkingLevel: () => ThinkingLevel
  /** Read per message: whether the model plans as a spec instead of building. */
  planMode?: () => boolean
  onError?: (error: unknown) => void
  diagnosticContext?: AIDiagnosticContext
  /** Records each run so a saved trace can rebuild its requests. */
  recorder?: RunRecorder
  skills?: SkillLibrary
  /**
   * Whether the person has a message waiting to go in mid-turn. The run then ends once the
   * current step's tool calls finish, and the chat sends that message next.
   */
  yieldWhen?: () => boolean
  /** The model's context limits, for compacting between steps; the Design model's by default. */
  contextLimits?: () => Promise<ContextLimits | null>
  /**
   * Tools from outside MCP connections, read for each message. Each call waits for the person to
   * allow it, and the chat sends the reply on once every call in the step is answered.
   */
  externalTools?: (signal?: AbortSignal) => Promise<ToolSet>
}

function callSettings(
  providerID: AIProviderID,
  cacheOptions: AIProviderOptions | undefined,
  thinkingLevel: ThinkingLevel,
  minReasoningEffort: ReasoningEffort | undefined
) {
  const { reasoning, providerOptions } = reasoningCallSettings(
    providerID,
    thinkingLevel,
    minReasoningEffort
  )
  // OpenRouter reads caching and reasoning from the same namespace, so merge them per key.
  const merged =
    cacheOptions || providerOptions
      ? toMerged(cacheOptions ?? {}, providerOptions ?? {})
      : undefined
  return { reasoning, providerOptions: merged }
}

/**
 * An outside tool its connection no longer offers, for a call answered before it went: the call
 * is not sent, and the model and the card read why. Earlier results still read as the tool's.
 */
function unavailableTool(name: string, tool: ToolSet[string]): ToolSet[string] {
  return {
    ...tool,
    needsApproval: undefined,
    execute: () => {
      throw new MCPToolError(
        `${name} is no longer available, as its connection was turned off or no longer lists it, so the call was not sent.`
      )
    }
  }
}

export function createToolLoopTransport({
  store,
  providerID,
  model,
  effectiveModelID,
  minReasoningEffort,
  maxOutputTokens,
  thinkingLevel,
  planMode = () => false,
  onError,
  diagnosticContext = {},
  recorder,
  skills = appSkillLibrary,
  yieldWhen = () => false,
  contextLimits,
  externalTools
}: ToolLoopTransportOptions) {
  const tools: AITools = {
    ...createAITools(
      store,
      diagnosticContext,
      providerTakesWebPImages(providerID) ? encodeWebPModelImage : undefined
    ),
    ...createSkillTools(() => offeredSkills)
  }
  // Read again for each message, so skills installed or switched off since apply to the next one.
  // Only skills the model may load: one the user runs by name stays out of the listing and tools.
  const modelSkills = () => skills.enabled().filter((skill) => skill.modelInvocable)
  let offeredSkills = modelSkills()
  // The outside tools this message offers. They join the catalog, which the agent reads them from
  // and which keeps those offered before for validating history; OpenPencil's keep their names.
  const ownNames = new Set(Object.keys(tools))
  let externalNames: string[] = []
  async function loadExternalTools(signal?: AbortSignal): Promise<void> {
    if (!externalTools) return
    const loaded = await externalTools(signal)
    externalNames = Object.keys(loaded).filter((name) => !ownNames.has(name))
    for (const [name, tool] of Object.entries(tools)) {
      if (!ownNames.has(name) && !(name in loaded)) tools[name] = unavailableTool(name, tool)
    }
    for (const name of externalNames) tools[name] = loaded[name]
  }
  // Outside tools offered before that this message does not: a call the person allowed meanwhile
  // still gets its result, an error, while the model is not offered them (`activeTools`).
  const droppedTools = () =>
    Object.fromEntries(
      Object.entries(tools).filter(([name]) => !ownNames.has(name) && !externalNames.includes(name))
    )
  // The Design prompt as it was when the chat started, as an agent's session keeps it; a change in
  // Settings applies to the next chat. The skill catalog is read again for each message.
  const designPrompt = systemPrompt()
  let instructions = designPrompt
  // Whether the message in progress was sent in Plan mode.
  let planning = false
  const toolDefs = new Map(aiToolDefinitions.map((def) => [def.name, def]))
  // The reply in progress; a transport sends one message at a time.
  let run = currentRun(store)
  // While JSX or a spec's Markdown streams, it draws as it is written, and the chat's agent moves
  // through what appears, here and on the screens of everyone else in the room.
  const preview = createRunPreview(store)
  for (const name of PREVIEW_TOOLS) {
    const tool = tools[name]
    tool.onInputStart = ({ toolCallId, abortSignal }) =>
      preview.start(toolCallId, name, abortSignal)
    tool.onInputDelta = ({ toolCallId, inputTextDelta }) =>
      preview.delta(toolCallId, inputTextDelta)
    tool.onInputAvailable = ({ toolCallId }: ToolExecutionOptions<unknown>) =>
      preview.finish(toolCallId)
  }
  const cacheProviderOptions = promptCachingOptions(providerID, effectiveModelID)
  // A reopened conversation keeps its ID, so a provider that caches by it keeps the cache.
  const headers = conversationHeaders(providerID, diagnosticContext.sessionId)
  let recording: RunRecording | undefined
  // The last step's tokens: what the reply's final request held, which the next one starts from.
  let lastStep: { inputTokens: number; outputTokens: number } | null = null
  let firstRequestTokens: number | undefined
  const stepCompaction = createStepCompaction(model, contextLimits)
  const agent = new ToolLoopAgent({
    model,
    instructions: designPrompt,
    tools,
    maxOutputTokens,
    prepareStep: (step) => stepCompaction.prepareStep(step),
    // Kept only to fingerprint each step's request for its trace.
    include: { requestMessages: recorder !== undefined },
    prepareCall: (options) => {
      const enabledNames = new Set(
        enabledAIToolDefinitions(aiToolOverrides.value, store.state.documentKind).map(
          (tool) => tool.name
        )
      )
      if (offeredSkills.length > 0) for (const name of SKILL_TOOL_NAMES) enabledNames.add(name)
      for (const name of externalNames) enabledNames.add(name)
      preview.clear()
      // Keep the full catalog for validating history; offer only enabled tools to this request,
      // and in Plan mode only those that read, and the spec tools the plan is written with.
      const offered = Object.fromEntries(
        Object.entries(tools).filter(([name]) =>
          planning
            ? (enabledNames.has(name) || isPlanTool(name)) && offeredWhilePlanning(name, toolDefs)
            : enabledNames.has(name)
        )
      )
      recording?.offer(offered)
      const dropped = droppedTools()
      return {
        ...options,
        instructions,
        stopWhen: [stepCountIs(currentRun(store).maxSteps), () => yieldWhen()],
        tools: { ...offered, ...dropped },
        ...(isEmptyObject(dropped) ? {} : { activeTools: Object.keys(offered) }),
        maxOutputTokens,
        ...(headers && { headers }),
        ...callSettings(providerID, cacheProviderOptions, thinkingLevel(), minReasoningEffort)
      }
    },
    onFinish: () => {
      preview.clear()
      endRun(store, run)
      recording?.end('completed')
    },
    onStepFinish: (step) => {
      const { usage } = step
      // A step without a count says nothing of what the request held, so the last counted stands.
      if (usage.inputTokens !== undefined) {
        lastStep = { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens ?? 0 }
        firstRequestTokens ??= usage.inputTokens
      }
      preview.clear()
      recordStep(store)
      recording?.step(step)
      recordModelStepCompleted(
        {
          provider: providerID,
          model: effectiveModelID,
          inputTokens: usage.inputTokens ?? null,
          outputTokens: usage.outputTokens ?? null,
          cacheReadTokens: usage.inputTokenDetails.cacheReadTokens ?? null,
          cacheWriteTokens: usage.inputTokenDetails.cacheWriteTokens ?? null
        },
        diagnosticContext
      )
    }
  })

  function handleError(error: unknown): string {
    // A tool call that failed is the call's result, which the model reads; the reply goes on. The
    // agent passes some, such as a resumed call's rejected input, as their message alone.
    if (typeof error === 'string') return error
    if (error instanceof MCPToolError || InvalidToolInputError.isInstance(error)) {
      return error.message
    }
    preview.clear()
    endRun(store, run)
    recording?.fail(error)
    onError?.(error)
    return 'The provider rejected the request.'
  }
  const transport = new DirectChatTransport({
    agent,
    onError: handleError,
    // The reply keeps its tokens, which the transcript shows and the context meter reads.
    messageMetadata: ({ part }) => {
      const compacted = stepCompaction.metadataFor(part)
      if (compacted) return compacted
      if (part.type === 'start' && planning) return PLAN_REPLY_METADATA
      if (part.type !== 'finish' || !lastStep) return undefined
      const usage: ReplyUsage = {
        contextTokens: lastStep.inputTokens + lastStep.outputTokens,
        firstRequestTokens,
        inputTokens: part.totalUsage.inputTokens ?? 0,
        outputTokens: part.totalUsage.outputTokens ?? 0,
        cacheReadTokens: part.totalUsage.inputTokenDetails.cacheReadTokens ?? null
      }
      return { usage }
    }
  }) as ChatTransport<UIMessage>
  return resumableTransport({
    reconnectToStream: (options) => transport.reconnectToStream(options),
    async sendMessages(sent) {
      // A compacted conversation reaches the model as its summary and what followed it. The chat
      // keeps its messages reactive, and the agent copies an allowed call's input to run it.
      const options = { ...sent, messages: messagesSinceCompaction(plainMessages(sent.messages)) }
      // The run starts as the message is sent, so a Stop before the model is reached ends it.
      const started = startRun(store, maxAgentSteps.value, effectiveModelID)
      run = started
      lastStep = null
      firstRequestTokens = undefined
      await stepCompaction.begin(options.messages, options.abortSignal)
      await Promise.all([skills.refresh(), loadExternalTools(options.abortSignal)])
      offeredSkills = modelSkills()
      planning = planMode()
      const catalog = skillCatalog(offeredSkills)
      instructions = compact([designPrompt, catalog, planning && PLAN_MODE_PROMPT]).join('\n\n')
      const { sessionId, runId } = diagnosticContext
      const startedRecording =
        sessionId && runId
          ? recorder?.start({
              conversationId: sessionId,
              runId,
              model: { provider: providerID, id: effectiveModelID },
              settings: {
                maxOutputTokens,
                maxSteps: started.maxSteps,
                thinking: thinkingLevel(),
                cache: cacheProviderOptions !== undefined
              },
              instructions,
              messages: options.messages
            })
          : undefined
      recording = startedRecording
      // Stopping a reply ends the run without onFinish.
      const stop = () => {
        endRun(store, started)
        startedRecording?.end('stopped')
      }
      const { abortSignal } = options
      if (abortSignal?.aborted) stop()
      else if (abortSignal) useEventListener(abortSignal, 'abort', stop)
      // DirectChatTransport handles error chunks, but not a rejected underlying stream.
      return createUIMessageStream<UIMessage>({
        execute: async ({ writer }) => {
          writer.merge(await transport.sendMessages(options))
        },
        onError: handleError
      })
    }
  })
}
