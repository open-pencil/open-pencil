<script setup lang="ts">
import { computed, onActivated, onMounted, provide, useTemplateRef, watch } from 'vue'

import { providerKind } from '@open-pencil/core/constants'
import { useMessages } from '@open-pencil/vue/i18n'

import { isAttachableImageFile, revokeImagePreviewURL } from '@/app/ai/attachment/image/prepare'
import { useChatContext } from '@/app/ai/chat/compaction/limits'
import { compactionOf } from '@/app/ai/chat/compaction/marker'
import { useChatCompaction } from '@/app/ai/chat/compaction/use'
import { documentChat, provideDocumentChat } from '@/app/ai/chat/document'
import { chatDocumentId } from '@/app/ai/chat/history/document'
import { planBuildSubmission } from '@/app/ai/chat/plan/build'
import { leadingCommand, type LeadingCommand } from '@/app/ai/chat/references/command'
import { useChatRunLocation } from '@/app/ai/chat/run-location'
import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import { useChatSubmission } from '@/app/ai/chat/submission/use'
import { useChatSuggestions } from '@/app/ai/chat/suggestions/use'
import { waitsInLastReply } from '@/app/ai/chat/tool-calls/approval'
import { saveChatTrace } from '@/app/ai/chat/trace/export'
import { useAIChat } from '@/app/ai/chat/use'
import { ModelQuestionUnsupportedError } from '@/app/ai/models/ask'
import { openAISetup } from '@/app/ai/models/settings/onboarding/dialog'
import { reviewOf } from '@/app/ai/review/message'
import {
  ReviewEmptyError,
  ReviewImagesUnreadableError,
  ReviewModelMissingError
} from '@/app/ai/review/run'
import { useChatReview } from '@/app/ai/review/use'
import { didHitStepLimit } from '@/app/ai/tools'
import { cloudBillingURL } from '@/app/cloud/integration'
import { useEditorStore } from '@/app/editor/active-store'
import { useDateFormat } from '@/app/i18n/date'
import { openSettingsDialog } from '@/app/settings/dialog'
import { openExternalLink, toast } from '@/app/shell/ui'
import ChatContextMeter from '@/components/chat/ChatContextMeter.vue'
import ChatContextWarning from '@/components/chat/ChatContextWarning.vue'
import ChatCreditBalance from '@/components/chat/ChatCreditBalance.vue'
import ChatFollowAgentsToggle from '@/components/chat/ChatFollowAgentsToggle.vue'
import ChatHistory from '@/components/chat/ChatHistory.vue'
import ChatInput from '@/components/chat/ChatInput.vue'
import ChatProviderSetup from '@/components/chat/ChatProviderSetup.vue'
import ChatRunLocation from '@/components/chat/ChatRunLocation.vue'
import ChatTranscript from '@/components/chat/ChatTranscript.vue'
import ChatSubagentHeader from '@/components/chat/subagent/ChatSubagentHeader.vue'
import ChatSubagentThread from '@/components/chat/subagent/ChatSubagentThread.vue'
import { useSubagentThread } from '@/components/chat/subagent/useSubagentThread'
import { CHAT_CHANGE_REVIEW, CHAT_TOOL_APPROVAL } from '@/components/chat/tool/context'
import AppButton from '@/components/ui/button/AppButton.vue'
import { useImageDrop } from '@/components/ui/drop/useImageDrop'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import PanelDrillIn from '@/components/ui/panel/PanelDrillIn.vue'

const { isConfigured, providerID } = useAIChat()
/**
 * The chat of this tab's document, which outlives the panel: a reply goes on while another tab is
 * in front, and this panel picks it up again when the tab comes back.
 */
const store = useEditorStore()
const documentChatState = documentChat(store)
provideDocumentChat(documentChatState)
const { history, session, queue, chat } = documentChatState
const { ensureChat } = history
const { compactAgent, failure: chatFailure, clearFailure: clearChatFailure } = session
const { queuedMessages, removeQueuedMessage, enqueueMessage, takeNextMessage } = queue
const ai = useMessages('ai')
const plans = useMessages('ai/plan')
const dates = useDateFormat()
const runLocation = useChatRunLocation()

const compaction = useChatCompaction({
  chat,
  ensureChat,
  flush: history.flush,
  compactAgent,
  // An answer to a tool call sends the reply on, which a summary written meanwhile would miss.
  held: () => submission.answering.value
})
const review = useChatReview({
  chat,
  ensureChat,
  store: () => store,
  generation: () => viewGeneration,
  flush: history.flush
})
const submission = useChatSubmission({
  chat,
  ensureChat,
  flush: history.flush,
  clearFailure: clearChatFailure,
  getEditor: () => store,
  messages: computed(() => ({
    openSettings: ai.value.openProviderSettingsAction,
    requestFailed: ai.value.chatRequestFailed,
    visionUnavailable: ai.value.visionModelUnavailable,
    cloudUnavailable: ai.value.chatCloudUnavailable,
    runSetup: ai.value.aiSetupRun,
    agentSetup: {
      'companion-missing': ai.value.chatPiCompanionMissing,
      'companion-outdated': ai.value.chatPiCompanionOutdated,
      'mcp-outdated': ai.value.chatMCPOutdated,
      'pi-sign-in': ai.value.chatPiSignIn,
      'pi-model': ai.value.chatPiModel
    }
  })),
  reportError: toast.error,
  openModelSettings: () => openSettingsDialog('ai'),
  openSetup: () => openAISetup(),
  prepare: (current, text) => compaction.compactIfFull(current, text)
})

const chatInput = useTemplateRef<{
  restoreDraft: (submission: ChatSubmission) => void
  dropFiles: (files: File[]) => void
  writeDraft: (text: string) => void
}>('chatInput')
const suggestions = useChatSuggestions()
const panel = useTemplateRef<HTMLElement>('panel')
// Images dropped anywhere on the chat go to the composer, when there is one to take them.
const { dragging: draggingImages } = useImageDrop(panel, {
  enabled: () => chatInput.value !== null,
  accepts: isAttachableImageFile,
  onImages: (files) => chatInput.value?.dropFiles(files)
})
let viewGeneration = 0

/**
 * Puts an unsent message back only in the conversation it was written in. `/compact` compacts
 * instead of sending, whether typed now or waiting in the queue, and what waits behind it goes
 * next.
 */
async function submitMessage(message: ChatSubmission) {
  // Counted on the document, so a panel shown again meanwhile sends nothing ahead of it.
  documentChatState.pending.sends++
  let completed = false
  try {
    completed = await sendMessage(message)
  } finally {
    documentChatState.pending.sends--
    // What waits goes next once this went through, as after a reply that ended while the send was
    // still finishing with no panel shown to see it end; a failed one, such as a review the next
    // message builds on, keeps it waiting.
    if (completed) sendWaitingOnShow()
  }
}

/** Whether the message went through: sent, or its review or compaction done. */
async function sendMessage(message: ChatSubmission): Promise<boolean> {
  const generation = viewGeneration
  const reviewAsk = reviewCommand(message)
  if (reviewAsk) {
    const reviewed = await review.review({ focus: reviewAsk.rest, references: message.images })
    if (!reviewed && generation === viewGeneration) chatInput.value?.restoreDraft(message)
    else for (const image of message.images) revokeImagePreviewURL(image.previewURL)
    return reviewed
  }
  const command = compactCommand(message)
  if (command) {
    const compacted = await compaction.compact({
      trigger: 'manual',
      instructions: command.rest || undefined
    })
    if (!compacted && generation === viewGeneration) chatInput.value?.restoreDraft(message)
    return compacted
  }
  if (await submission.submit(message)) return true
  if (generation === viewGeneration) chatInput.value?.restoreDraft(message)
  else for (const image of message.images) revokeImagePreviewURL(image.previewURL)
  return false
}
// Restoring local history must not open a provider connection or read credentials.
void history.initialize().catch(() => {
  toast.error(ai.value.chatHistoryFailed)
})

const messages = computed(() => chat.value?.messages ?? history.messages.value)
/**
 * The field waits while attachments are prepared or the history switches conversations. A send
 * opens the chat through the history itself, which must not lock the field for those moments:
 * it would flash disabled and swap its placeholder on every message.
 */
const inputLocked = computed(
  () => submission.busy.value || (history.busy.value && submission.sending.value === null)
)
const subagentThread = useSubagentThread(messages, () => history.current.value?.id)
const subagentHeader = useTemplateRef<{ focus: () => void }>('subagentHeader')
const context = useChatContext(messages)
/** Past this share of its window, a bar over the message field offers to compact. */
const CONTEXT_WARNING = 0.7
const contextPercent = computed(() =>
  context.ratio.value === null ? null : Math.round(Math.min(1, context.ratio.value) * 100)
)

/**
 * The command when `message` starts with `/compact`, and what to keep after it: the chat
 * summarizes a model it calls itself and asks Pi to compact its own context. An ACP agent's
 * own `/compact` goes to it as written.
 */
function compactCommand(message: ChatSubmission): LeadingCommand | null {
  if (providerKind(providerID.value) === 'acp' || message.images.length > 0) return null
  const command = leadingCommand(message.displayText)
  return command?.name === 'compact' ? command : null
}

/**
 * The command when `message` starts with `/review`, and what to focus on after it: the Review
 * model reviews the design whatever holds the chat, so an agent's own `/review` is not offered.
 * Attached images are references the design is compared against.
 */
function reviewCommand(message: ChatSubmission): LeadingCommand | null {
  const command = leadingCommand(message.displayText)
  return command?.name === 'review' ? command : null
}

/** Sends a review's findings to the Design model as the person's message. */
function fixReview(messageId: string): void {
  const found = messages.value.find((message) => message.id === messageId)
  const findings = found ? reviewOf(found)?.findings : undefined
  if (!findings) return
  const text = ai.value.reviewFixRequest({ findings })
  void submitMessage({ modelText: text, displayText: text, images: [], nodes: [] })
}

/**
 * Builds a plan: leaves Plan mode and sends the plan as the spec reads now, with the person's
 * edits, as their message.
 */
async function buildPlan(specId: string): Promise<void> {
  const message = await planBuildSubmission(store, specId, (plan) =>
    plans.value.buildRequest({ plan })
  )
  if (!message) {
    toast.error(plans.value.specMissing)
    return
  }
  documentChatState.choices.planMode.value = false
  void submitMessage(message)
}

/** What a review that failed tells the person, by why it failed. */
function reviewFailure(error: unknown): string {
  if (error instanceof ReviewModelMissingError) return ai.value.reviewNoModel
  if (error instanceof ReviewImagesUnreadableError) return ai.value.reviewImagesUnreadable
  if (error instanceof ReviewEmptyError) return ai.value.reviewEmpty
  if (error instanceof ModelQuestionUnsupportedError) return ai.value.reviewUnsupported
  return ai.value.reviewFailed
}

/**
 * Whether a review can start or send its findings on: the chat takes a message now. A reopened
 * conversation has no live chat until one is sent, and sending makes it.
 */
const reviewReady = computed(
  () =>
    isConfigured.value &&
    status.value === 'ready' &&
    !submission.busy.value &&
    !compaction.compacting.value &&
    !review.reviewing.value &&
    !history.readOnly.value
)
// A change preview asks the Review model about its edit while the chat is idle.
provide(CHAT_CHANGE_REVIEW, {
  review: (toolCallId) => void review.reviewToolChange(toolCallId),
  ready: reviewReady
})
// A tool call that waits for the person is answered in the chat, which then sends the reply on.
provide(CHAT_TOOL_APPROVAL, {
  // Also after a failed reply, which keeps its waiting calls; never while a message is on its way
  // or the conversation is compacted, whose summary the reply going on would leave out of date.
  answerable: (approvalId) =>
    isConfigured.value &&
    (status.value === 'ready' || status.value === 'error') &&
    !submission.busy.value &&
    submission.sending.value === null &&
    !compaction.compacting.value &&
    !history.readOnly.value &&
    waitsInLastReply(messages.value, approvalId),
  answer: (approvalId, approved) => void submission.answer(approvalId, approved)
})

watch(
  () => review.failed.value,
  (failed) => {
    if (failed) toast.error(reviewFailure(failed))
  }
)

/** Compacts now, from the bar near the limit; a reply in progress finishes first. */
function compactConversation(): void {
  if (status.value === 'streaming' || status.value === 'submitted') return
  void compaction.compact({ trigger: 'manual' })
}

watch(
  () => compaction.failed.value,
  (failed) => {
    if (failed)
      toast.error(ai.value.compactionFailed, {
        label: ai.value.retryRequest,
        run: () => void compaction.retry()
      })
  }
)
const historyOptions = computed(() => {
  const current = history.current.value
  const rows = [...history.conversations.value]
  if (current && !rows.some((row) => row.id === current.id)) rows.unshift(current)
  return rows.map((conversation) => ({
    ...conversation,
    available: conversation.documentId === chatDocumentId(store)
  }))
})
const agentHistoryReadOnly = computed(
  () => history.agentReadOnly.value && (!chat.value || history.chatEnded.value)
)
async function historyAction(action: () => Promise<unknown>) {
  const generation = ++viewGeneration
  const left = history.current.value?.id
  let switched = false
  submission.cancel()
  // Held on the document, so stopping the reply sends nothing, nor does a panel shown meanwhile.
  documentChatState.pending.switching = true
  try {
    await chat.value?.stop()
    await action()
    switched = true
  } catch {
    toast.error(ai.value.chatHistoryFailed)
  } finally {
    documentChatState.pending.switching = false
    if (generation === viewGeneration) {
      // Waiting messages belong to the conversation that was left, which a switch failing part
      // way, after it opened another, has left too; a switch that failed before keeps them.
      if (switched || history.current.value?.id !== left) {
        chat.value = null
        queue.clearQueuedMessages()
      } else if (status.value === 'ready') {
        // The stopped reply may have ended while the switch held the queue, which then waits
        // for no reply to end.
        sendNextQueued()
      }
    }
  }
}

async function renameConversation(id: string, title: string) {
  try {
    await history.rename(id, title)
  } catch {
    toast.error(ai.value.chatHistoryFailed)
  }
}

async function saveTrace(id: string) {
  const conversation = history.current.value
  if (conversation?.id !== id) return
  try {
    await saveChatTrace(conversation, messages.value)
  } catch {
    toast.error(ai.value.chatTraceFailed)
  }
}

/**
 * A Cloud that bills sells more credits; a self-hosted one has only the allowance its
 * administrator set, which renews or is raised.
 */
function cloudCreditsMessage(resetsAt: string | undefined): string {
  if (cloudBillingURL.value) return ai.value.chatCloudCreditsExhausted
  if (!resetsAt) return ai.value.chatCloudAllowanceUsed
  return ai.value.chatCloudAllowanceUsedUntil({ date: dates.format(resetsAt, 'dayTime') })
}
const failureMessage = computed(() => {
  switch (chatFailure.value?.reason) {
    case 'authentication':
      return ai.value.chatAuthenticationFailed
    case 'forbidden':
      return ai.value.chatForbidden
    case 'insufficient-credit':
      return ai.value.chatInsufficientCredit
    case 'cloud-credits-exhausted':
      return cloudCreditsMessage(chatFailure.value.resetsAt)
    case 'model-not-found':
      return ai.value.chatModelNotFound
    case 'agent-not-installed':
      return ai.value.chatAgentNotInstalled
    case 'network':
      return ai.value.chatNetworkFailed
    case 'output-limit':
      return ai.value.chatOutputLimit
    case 'rate-limit':
      return ai.value.chatRateLimited
    case 'request-failed':
      return ai.value.chatRequestFailed
    case 'sign-in-expired':
      return ai.value.chatSignInExpired
    case 'plan-forbidden':
      return ai.value.chatPlanForbidden
    case 'context-limit':
      return ai.value.chatContextLimit
    default:
      return null
  }
})
const failureHasSettingsAction = computed(() =>
  ['authentication', 'forbidden', 'model-not-found', 'sign-in-expired', 'plan-forbidden'].includes(
    chatFailure.value?.reason ?? ''
  )
)
const status = computed(() => chat.value?.status ?? 'ready')

/**
 * A message written while the agent works waits for it: Enter steers, which the built-in chat
 * takes in once the current tool calls finish, and Alt+Enter waits until all work is done.
 */
function sendOrQueue(message: ChatSubmission, afterWork: boolean) {
  // A send still opening its chat has no status yet; sending now would replace it, so this waits
  // with the rest and goes after that reply. A send that fails first keeps it, as a failed reply does.
  const pending = submission.sending.value !== null
  if (pending || status.value === 'streaming' || status.value === 'submitted') {
    enqueueMessage(message, afterWork ? 'follow-up' : 'steer')
    return
  }
  void submitMessage(message)
}
// Once a reply ends, what waited goes next, one message per reply; a failed reply keeps them.
function sendNextQueued() {
  const next = takeNextMessage()
  if (next) void submitMessage(next)
}
watch(status, (now, before) => {
  if (now !== 'ready' || before === 'ready') return
  sendWaitingOnShow()
})
const showContinue = computed(() => {
  if (history.readOnly.value || agentHistoryReadOnly.value) return false
  if (status.value !== 'ready') return false
  if (messages.value.length === 0) return false
  const last = messages.value[messages.value.length - 1]
  return last.role === 'assistant' && didHitStepLimit()
})

// Asking again clears the failure, and its notice goes with it.
let failureToast: number | null = null
/** The notice outlives a switch to another tab, whose chat its Retry must not touch. */
function retryFailed(messageId: string | undefined): void {
  if (messageId && chat.value?.messages.at(-1)?.id === messageId) void submission.regenerate()
}
watch(
  () => chatFailure.value?.reason,
  (reason) => {
    if (failureToast !== null) toast.remove(failureToast)
    failureToast = null
    // The install guidance stays in the panel until the next message clears it.
    if (!reason || reason === 'agent-not-installed') return
    const failedId = chat.value?.messages.at(-1)?.id
    failureToast = toast.error(
      failureMessage.value ?? ai.value.chatRequestFailed,
      failureAction(failedId)
    )
  }
)
/**
 * Compacts what came before the failed request, which stays after the summary, and asks again;
 * the request itself is what the model is to answer.
 */
async function compactAndRetry(failedId: string | undefined): Promise<void> {
  const request = messages.value.findLast(
    (message) => message.role === 'user' && compactionOf(message) === null
  )
  if (!request) return
  if (await compaction.compact({ trigger: 'manual', before: request.id })) retryFailed(failedId)
}
function failureAction(failedId: string | undefined): { label: string; run: () => void } {
  const billingURL = cloudBillingURL.value
  // A request past the window goes again once the conversation is compacted.
  if (chatFailure.value?.reason === 'context-limit') {
    return { label: ai.value.compactAndRetry, run: () => void compactAndRetry(failedId) }
  }
  if (chatFailure.value?.reason === 'cloud-credits-exhausted' && billingURL) {
    return { label: ai.value.manageCloudPlanAction, run: () => void openExternalLink(billingURL) }
  }
  return failureHasSettingsAction.value
    ? { label: ai.value.openProviderSettingsAction, run: () => openSettingsDialog('ai') }
    : { label: ai.value.retryRequest, run: () => retryFailed(failedId) }
}
// The document reopening or loading again, as after a reload of its file; the panel belongs to
// this tab, so another tab coming to the front unmounts it instead and leaves the chat running.
watch(
  () => store.state.preparation,
  async (preparation) => {
    if (preparation) {
      viewGeneration++
      submission.cancel()
      return
    }
    const generation = ++viewGeneration
    const conversationId = history.current.value?.id
    submission.cancel()
    try {
      await history.initialize()
    } catch {
      if (generation === viewGeneration) {
        chat.value = null
        toast.error(ai.value.chatHistoryFailed)
      }
      return
    }
    // A page switch keeps the document and its conversation, so a running chat stays attached.
    if (generation === viewGeneration && history.current.value?.id !== conversationId) {
      chat.value = null
    }
  }
)

/**
 * Sends what waits once nothing holds it: a reply that ended while the tab was in the back, or
 * while a send was still finishing. A message still being sent keeps its place ahead of them.
 */
function sendWaitingOnShow() {
  const { switching, sends } = documentChatState.pending
  if (status.value === 'ready' && !switching && sends === 0) sendNextQueued()
}
onMounted(sendWaitingOnShow)
onActivated(sendWaitingOnShow)

function handleStop() {
  submission.stop()
}
</script>

<template>
  <div
    ref="panel"
    data-test-id="chat-panel"
    class="flex min-w-0 flex-1 flex-col overflow-hidden select-text"
  >
    <!-- An open subagent thread names itself in the header's place, with the way back. -->
    <ChatSubagentHeader
      v-if="subagentThread.open.value && subagentThread.transcript.value"
      ref="subagentHeader"
      :transcript="subagentThread.transcript.value"
      @back="subagentThread.close"
    />
    <ChatHistory
      v-else
      :saved="history.conversations.value.some((row) => row.id === history.current.value?.id)"
      :conversations="historyOptions"
      :selected-id="history.current.value?.id"
      :disabled="history.busy.value"
      @create="historyAction(history.newChat)"
      @select="historyAction(() => history.open($event))"
      @rename="renameConversation"
      @save-trace="saveTrace"
      @delete="historyAction(() => history.remove($event))"
    >
      <template #actions>
        <ChatContextMeter
          v-if="context.limits.value && context.used.value !== null && context.compactsAt.value"
          :used="context.used.value"
          :context-window="context.limits.value.contextWindow"
          :compacts-at="context.compactsAt.value"
          :replying="status === 'streaming' || status === 'submitted'"
        />
        <!-- Without a known window there is no meter, and Cloud credits show on their own. -->
        <ChatCreditBalance v-else :replying="status === 'streaming' || status === 'submitted'" />
        <ChatFollowAgentsToggle />
      </template>
    </ChatHistory>
    <p v-if="history.storageError.value" role="alert" class="px-3 py-2 text-xs text-error">
      {{ ai.chatStorageFailed }}
    </p>
    <ChatProviderSetup v-if="!isConfigured" />

    <template v-if="isConfigured || messages.length">
      <!-- The thread's way back is in the header, which takes focus as the thread opens. -->
      <PanelDrillIn
        :open="subagentThread.open.value"
        @open-auto-focus="
          (event) => {
            event.preventDefault()
            subagentHeader?.focus()
          }
        "
      >
        <template #detail>
          <ChatSubagentThread
            v-if="subagentThread.transcript.value"
            :transcript="subagentThread.transcript.value"
          />
        </template>
        <ChatTranscript
          :messages="messages"
          :status="status"
          :show-continue="showContinue"
          :interrupted="Boolean(history.current.value?.interrupted) && status === 'ready'"
          :queued="queuedMessages"
          :steers="providerKind(providerID) === 'api'"
          :sending="submission.sending.value?.displayText ?? null"
          :compacting="compaction.compacting.value"
          :reviewing="review.reviewing.value"
          :reviews-actionable="reviewReady"
          :suggestions="chatInput ? suggestions : []"
          @suggest="(text) => chatInput?.writeDraft(text)"
          @remove-queued="removeQueuedMessage"
          @fix-review="fixReview"
          @build-plan="buildPlan"
          :nodes-live="!history.readOnly.value"
          :interactive="
            chat !== null &&
            !submission.busy.value &&
            !compaction.compacting.value &&
            !review.reviewing.value
          "
          @regenerate="submission.regenerate()"
          @revert="(messageId) => submission.revert(messageId)"
          @restore="(messageId) => submission.restore(messageId)"
          @edit="(messageId, text) => submission.resend(messageId, text)"
          @continue="
            submission.submit({
              modelText: 'Continue where you left off',
              displayText: 'Continue where you left off',
              images: [],
              nodes: []
            })
          "
        />
      </PanelDrillIn>

      <p v-if="agentHistoryReadOnly" role="status" class="px-3 py-2 text-xs text-muted">
        {{ ai.chatAgentReadOnly }}
      </p>
      <p v-if="history.readOnly.value" role="status" class="px-3 py-2 text-xs text-muted">
        {{ ai.chatReadOnly }}
      </p>
      <ChatRunLocation
        v-if="runLocation"
        :agent="runLocation.agent"
        :page="runLocation.page"
        @open="runLocation.open"
      />
      <AppAlert
        v-if="chatFailure?.reason === 'agent-not-installed'"
        class="mx-3 mb-2"
        tone="error"
        :heading="ai.chatAgentNotInstalled"
      >
        <template #actions>
          <AppButton size="xs" variant="outline" @click="openSettingsDialog('ai')">
            {{ ai.openProviderSettingsAction }}
          </AppButton>
        </template>
      </AppAlert>
      <ChatContextWarning
        v-if="
          isConfigured &&
          contextPercent !== null &&
          contextPercent >= CONTEXT_WARNING * 100 &&
          !history.readOnly.value
        "
        :percent="contextPercent"
        :compacting="compaction.compacting.value"
        @compact="compactConversation()"
      />
      <ChatInput
        v-if="isConfigured && !agentHistoryReadOnly && !history.readOnly.value"
        ref="chatInput"
        :status="status"
        :dragging="draggingImages"
        :disabled="inputLocked"
        @submit="sendOrQueue"
        @stop="handleStop"
        @interrupt="handleStop"
        @error="toast.error"
      />
    </template>
  </div>
</template>
