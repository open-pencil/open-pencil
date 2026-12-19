<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue'

import { providerKind } from '@open-pencil/core/constants'
import { useSelectionState } from '@open-pencil/vue/editor/selection-state'
import { useMessages } from '@open-pencil/vue/i18n'

import { agentModeCategories } from '@/app/ai/agents/acp/options'
import { revokeImagePreviewURL } from '@/app/ai/attachment/image/prepare'
import { MAX_IMAGE_ATTACHMENTS } from '@/app/ai/attachment/image/types'
import { useChatChoices, useDocumentChat } from '@/app/ai/chat/document'
import { requestedMention, takeMentionRequest } from '@/app/ai/chat/mention-request'
import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import { useAIChat } from '@/app/ai/chat/use'
import { designModelProfile } from '@/app/ai/models'
import ChatProfileSelect from '@/components/chat/ChatProfileSelect.vue'
import ChatThinkingSelect from '@/components/chat/ChatThinkingSelect.vue'
import { useComposerCompletions } from '@/components/chat/composer/useComposerCompletions'
import ChatAgentAccess from '@/components/chat/input/ChatAgentAccess.vue'
import ChatAgentModelMenu from '@/components/chat/input/ChatAgentModelMenu.vue'
import ChatAgentModeSelect from '@/components/chat/input/ChatAgentModeSelect.vue'
import ChatPlanModeSelect from '@/components/chat/input/ChatPlanModeSelect.vue'
import { useAttachmentDrafts } from '@/components/chat/input/useAttachments'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropOverlay from '@/components/ui/feedback/AppDropOverlay.vue'

import ChatComposer from './ChatComposer.vue'

const { providerID, providerDef, modelID, customModelID } = useAIChat()
const { takeBackMessages } = useDocumentChat().queue
const { chatAgentOptions } = useChatChoices()
const { editor, selectedIds } = useSelectionState()
const ai = useMessages('ai')
const attachmentMessages = useMessages('ai/attachments')

const {
  status,
  disabled = false,
  dragging = false
} = defineProps<{
  status: 'ready' | 'submitted' | 'streaming' | 'error'
  disabled?: boolean
  /** Whether images are being dragged over the chat, which shows where they will go. */
  dragging?: boolean
}>()

const emit = defineEmits<{
  /** `afterWork`: while the agent works, wait until it has finished (Alt+Enter). */
  submit: [submission: ChatSubmission, afterWork: boolean]
  stop: []
  interrupt: []
  error: [message: string]
}>()

const attachments = useAttachmentDrafts({
  editor,
  selectedIds,
  reportError: (message) => emit('error', message)
})
const {
  images,
  canMentionSelection,
  layerMentions,
  openImageDialog,
  addFiles,
  removeImage,
  handlePaste,
  takeSubmission,
  restoreSubmission
} = attachments

const composer = useTemplateRef<{
  restoreDraft: (text: string) => boolean
  insert: (text: string) => void
  write: (text: string) => void
}>('composer')

// Add to chat on the canvas mentions the frame here: at once, or as soon as the field mounts when
// the chat opened for it. A field locked by a message being sent or restored takes none, so the
// request never competes with putting back a draft; the person adds the frame again after.
watch(
  () => [requestedMention(editor), composer.value] as const,
  ([nodeIds, field]) => {
    if (!nodeIds || !field) return
    takeMentionRequest(editor)
    // Layers deleted since mention nothing, and leave the draft as it is.
    const mentions = disabled ? '' : layerMentions(nodeIds)
    if (mentions) field.insert(mentions)
  },
  { immediate: true, flush: 'post' }
)

const completions = useComposerCompletions()

/** Up on the first line takes waiting messages back to edit, their images with them. */
function takeBack(): string | null {
  const taken = takeBackMessages()
  if (taken.length === 0) return null
  for (const submission of taken) restoreSubmission(submission)
  return taken.map((submission) => submission.displayText).join('\n')
}

/** Puts back an unsent message with its attachments; releases them if newer text replaced it. */
function restoreDraft(submission: ChatSubmission): void {
  if (composer.value?.restoreDraft(submission.displayText)) restoreSubmission(submission)
  else for (const image of submission.images) revokeImagePreviewURL(image.previewURL)
}

/** Why images dropped now would not be attached, or null when they would. */
const dropRefusal = computed(() => {
  if (disabled) return attachmentMessages.value.dropImagesAfterReply
  if (images.value.length >= MAX_IMAGE_ATTACHMENTS) {
    return attachmentMessages.value.dropImagesLimit({ count: MAX_IMAGE_ATTACHMENTS })
  }
  return null
})

/** Attaches images dropped on the chat, unless they cannot be attached right now. */
function dropFiles(files: File[]): void {
  if (dropRefusal.value) {
    emit('error', dropRefusal.value)
    return
  }
  void addFiles(files)
}

/** Writes a request into the field for the person to send or change, as an example request does. */
function writeDraft(text: string): void {
  composer.value?.write(text)
}

defineExpose({ restoreDraft, dropFiles, writeDraft })

/** A coding agent sets its own thinking effort, so the composer offers no direct-model levels. */
const isAgentProvider = computed(() => providerKind(providerID.value) !== 'api')
/** An ACP agent, whose mode, model, and thinking level the composer offers by its own names. */
const isACPProvider = computed(() => providerKind(providerID.value) === 'acp')
/** Which of the agent's options is its mode, and which is access it keeps apart from it. */
const agentCategories = computed(() => agentModeCategories(chatAgentOptions.value ?? {}))
const isCustomProvider = computed(
  () => providerID.value === 'openai-compatible' || providerID.value === 'anthropic-compatible'
)
const customModelName = computed(() => customModelID.value.trim())
const usesCustomModel = computed(
  () => !!providerDef.value.supportsCustomModel && !!customModelName.value
)

const selectedModelName = computed(() => {
  if (usesCustomModel.value) return customModelName.value
  if (isCustomProvider.value) return ai.value.noModelChosen
  return providerDef.value.models.find((m) => m.id === modelID.value)?.name ?? modelID.value
})

// The composer switches configured Design-role profiles; raw provider model selection lives in Settings.
const selectedProfileName = computed(
  () => designModelProfile.value?.name ?? selectedModelName.value
)
</script>

<template>
  <ChatComposer
    ref="composer"
    :status="status"
    :disabled="disabled"
    :completions="completions"
    :take-back="takeBack"
    @submit="(text, afterWork) => emit('submit', takeSubmission(text), afterWork)"
    @stop="emit('stop')"
    @interrupt="emit('interrupt')"
    @paste="handlePaste"
  >
    <template v-if="images.length" #attachment>
      <div class="flex flex-wrap gap-1.5">
        <div
          v-for="(image, index) in images"
          :key="image.previewURL"
          class="flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-border bg-canvas p-1.5 shadow-xs"
        >
          <img
            :src="image.previewURL"
            :alt="image.file.name"
            width="40"
            height="40"
            class="size-10 shrink-0 rounded-md border border-border object-cover"
          />
          <span class="min-w-0 flex-1 truncate text-3xs text-surface">
            {{ image.file.name }}
          </span>
          <IconButton
            :label="attachmentMessages.removeImageAttachment({ name: image.file.name })"
            size="xs"
            @click="removeImage(index)"
          >
            <icon-lucide-x class="size-3" />
          </IconButton>
        </div>
      </div>
    </template>
    <template #overlay>
      <AppDropOverlay
        shape="field"
        :visible="dragging"
        :accepts="!dropRefusal"
        :label="dropRefusal ?? attachmentMessages.dropImagesToAttach"
      />
    </template>
    <template #leading>
      <IconButton
        :label="ai.mentionSelection"
        size="sm"
        :disabled="disabled || !canMentionSelection"
        @click="composer?.insert(layerMentions([...selectedIds]))"
      >
        <icon-lucide-mouse-pointer-2 class="size-4" />
      </IconButton>
      <IconButton
        :label="attachmentMessages.attachImages"
        size="sm"
        :disabled="disabled || images.length >= MAX_IMAGE_ATTACHMENTS"
        @click="openImageDialog()"
      >
        <icon-lucide-image-plus class="size-4" />
      </IconButton>
    </template>
    <template #model>
      <div class="@container flex min-w-0 items-center gap-0.5">
        <template v-if="isACPProvider">
          <ChatAgentModeSelect v-if="agentCategories.mode" :category="agentCategories.mode" />
          <ChatAgentAccess v-if="agentCategories.access" :category="agentCategories.access" />
          <!-- The model control folds by the room left to it, not by the row's. -->
          <div class="@container/model flex min-w-0 flex-1 justify-end">
            <ChatAgentModelMenu :access="agentCategories.access" />
          </div>
        </template>
        <template v-else>
          <ChatPlanModeSelect v-if="!isAgentProvider" />
          <ChatProfileSelect>
            <template #value>
              <span class="min-w-0 truncate">{{ selectedProfileName }}</span>
            </template>
          </ChatProfileSelect>
          <ChatThinkingSelect v-if="!isAgentProvider" />
        </template>
      </div>
    </template>
  </ChatComposer>
</template>
