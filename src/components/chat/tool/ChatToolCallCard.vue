<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { computed, inject, ref, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import {
  displayedToolOutput,
  toolDisplayName,
  toolErrorText,
  toolHasInput,
  toolImage,
  toolNodeIds,
  toolPhotoResults,
  toolSource,
  toolSummary,
  toolWebResults,
  type ToolCallPart
} from '@/app/ai/chat/tool-calls/display'
import { readToolChange } from '@/app/ai/tools/changes/store'
import { toolCallFields } from '@/app/shell/permission/tool-call'
import ChatToolChangeView from '@/components/chat/tool/ChatToolChangeView.vue'
import ChatToolNodeChips from '@/components/chat/tool/ChatToolNodeChips.vue'
import ChatToolPhotoResults from '@/components/chat/tool/ChatToolPhotoResults.vue'
import ChatToolWebResults from '@/components/chat/tool/ChatToolWebResults.vue'
import { CHAT_TOOL_APPROVAL } from '@/components/chat/tool/context'
import { toolCallState } from '@/components/chat/tool/state'
import { loadCodeViewer } from '@/components/code-editor/lazy'
import CodeViewer from '@/components/code-editor/LazyCodeViewer.vue'
import PermissionFields from '@/components/permission/PermissionFields.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { collapsibleContentMotion } from '@/theme/collapsible/collapsible'

import { chatToolCardTheme } from './ui'

/** `undone`: the user undid the call's edit, by Undo or the chat's Revert. */
const { part, undone = false } = defineProps<{ part: ToolCallPart; undone?: boolean }>()
const ai = useMessages('ai')
const ui = chatToolCardTheme()

const state = computed(() => toolCallState(part))
const name = computed(() => toolDisplayName(part))
const summary = computed(() => toolSummary(part))
const source = computed(() => toolSource(part))
const error = computed(() => toolErrorText(part))
const image = computed(() => toolImage(part))
const webResults = computed(() => toolWebResults(part))
const photoResults = computed(() => toolPhotoResults(part))
const nodeIds = computed(() => (state.value === 'pending' ? [] : toolNodeIds(part)))
const hasInput = computed(() => toolHasInput(part))
const output = computed(() => displayedToolOutput(part))
// Error results such as `apply_patch`'s mismatch report stay inspectable next to the alert.
const hasOutput = computed(() => output.value !== undefined)
// Streaming source is worth watching; other pending calls have nothing to show yet.
const expandable = computed(() => state.value !== 'pending' || source.value !== null)

const approval = inject(CHAT_TOOL_APPROVAL, null)
/** The approval this call waits on, when the person can answer it here. */
const approvalId = computed(() =>
  part.state === 'approval-requested' && approval?.answerable(part.approval.id)
    ? part.approval.id
    : null
)
/** What a waiting call would send, field by field, as an agent's permission question shows it. */
const approvalFields = computed(() => (approvalId.value ? toolCallFields(part.input) : []))
function answer(approved: boolean): void {
  if (approvalId.value) approval?.answer(approvalId.value, approved)
}

const change = computed(() => readToolChange(part.toolCallId))

type DetailView = 'changes' | 'input' | 'output'
const views = computed(() => {
  const available: { value: DetailView; label: string }[] = []
  if (change.value) available.push({ value: 'changes', label: ai.value.toolChanges })
  if (hasInput.value) available.push({ value: 'input', label: ai.value.toolInput })
  if (hasOutput.value) {
    let label: string = ai.value.toolOutput
    if (webResults.value) label = ai.value.webSearchSources
    else if (photoResults.value) label = ai.value.stockPhotoResults
    available.push({ value: 'output', label })
  }
  return available
})
const chosenView = ref<DetailView | null>(null)
const open = ref(false)
// A group's last row follows each new call; what was opened or chosen belongs to the one before.
watch(
  () => part.toolCallId,
  () => {
    open.value = false
    chosenView.value = null
  }
)
// What a call changed is the most useful view; until it exists, its output, then its input.
const shownView = computed<DetailView | null>(() => {
  const available = views.value.map((option) => option.value)
  if (chosenView.value && available.includes(chosenView.value)) return chosenView.value
  if (available.includes('changes')) return 'changes'
  return available.includes('output') ? 'output' : (available[0] ?? null)
})
const viewModel = computed({
  get: () => shownView.value ?? '',
  set: (value: string) => {
    chosenView.value = views.value.find((option) => option.value === value)?.value ?? null
  }
})
const stateLabel = computed(() => {
  switch (state.value) {
    case 'pending':
      return ai.value.toolRunning
    case 'approval':
      return ai.value.toolWaitingApproval
    case 'denied':
      return ai.value.toolDenied
    case 'done':
      return ai.value.toolFinished
    default:
      return ai.value.toolError
  }
})

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? ''
}
</script>

<template>
  <CollapsibleRoot
    v-model:open="open"
    :class="ui.root()"
    :data-tool-state="state"
    :data-undone="undone"
    data-slot="chat-tool-call"
  >
    <!-- Start loading CodeMirror on hover, so it is ready by the time the call opens. -->
    <CollapsibleTrigger
      :class="ui.trigger()"
      :disabled="!expandable"
      @pointerenter="loadCodeViewer"
      @focus="loadCodeViewer"
    >
      <span :class="ui.status()" :data-state="state" :aria-label="stateLabel" role="img">
        <icon-lucide-loader-circle
          v-if="state === 'pending'"
          :class="[ui.statusIcon(), 'animate-spin motion-reduce:animate-none']"
        />
        <icon-lucide-shield-question v-else-if="state === 'approval'" :class="ui.statusIcon()" />
        <icon-lucide-ban v-else-if="state === 'denied'" :class="ui.statusIcon()" />
        <icon-lucide-check v-else-if="state === 'done'" :class="ui.statusIcon()" />
        <icon-lucide-triangle-alert v-else :class="ui.statusIcon()" />
      </span>
      <span :class="ui.name()">{{ name }}</span>
      <span :class="ui.summary()">{{ summary }}</span>
      <span v-if="undone" :class="ui.undone()" data-slot="chat-tool-undone">
        <icon-lucide-undo-2 :class="ui.undoneIcon()" aria-hidden="true" />
        {{ ai.toolUndone }}
      </span>
      <icon-lucide-chevron-down v-if="expandable" :class="ui.chevron()" aria-hidden="true" />
    </CollapsibleTrigger>
    <div v-if="approvalId" :class="ui.approval()" data-slot="chat-tool-approval">
      <PermissionFields
        v-if="approvalFields.length > 0"
        :fields="approvalFields"
        :class="ui.approvalFields()"
      />
      <div :class="ui.approvalActions()">
        <p :class="ui.question()">{{ ai.toolApprovalQuestion }}</p>
        <AppButton size="xs" variant="ghost" data-test-id="chat-tool-deny" @click="answer(false)">
          {{ ai.toolDeny }}
        </AppButton>
        <AppButton
          size="xs"
          variant="solid"
          color="primary"
          data-test-id="chat-tool-allow"
          @click="answer(true)"
        >
          {{ ai.toolAllow }}
        </AppButton>
      </div>
    </div>
    <CollapsibleContent :class="collapsibleContentMotion">
      <div :class="ui.body()">
        <AppAlert v-if="error" tone="error" :heading="ai.toolError" :description="error" />
        <ChatToolNodeChips :ids="nodeIds" />
        <SegmentedControl
          v-if="views.length > 1"
          v-model="viewModel"
          :options="views"
          :label="ai.toolDetails"
          size="sm"
        />
        <ChatToolChangeView v-if="shownView === 'changes' && change" :change="change" />
        <template v-else-if="shownView === 'input'">
          <CodeViewer
            v-if="source"
            :code="source.code"
            :language="source.language"
            :label="ai.toolInput"
          />
          <CodeViewer
            v-else-if="hasInput"
            :code="json(part.input)"
            language="json"
            :label="ai.toolInput"
          />
        </template>
        <img
          v-else-if="shownView === 'output' && image"
          :src="image"
          :alt="summary || name"
          :class="ui.image()"
        />
        <ChatToolWebResults
          v-else-if="shownView === 'output' && webResults"
          :results="webResults"
        />
        <ChatToolPhotoResults
          v-else-if="shownView === 'output' && photoResults"
          :rows="photoResults"
        />
        <CodeViewer
          v-else-if="shownView === 'output'"
          :code="json(output)"
          language="json"
          :label="ai.toolOutput"
        />
      </div>
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
