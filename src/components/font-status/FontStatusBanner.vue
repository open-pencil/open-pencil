<script setup lang="ts">
import { computed, ref } from 'vue'

import type { DocumentFontFaceStatus } from '@open-pencil/core/text'
import { useMessages } from '@open-pencil/vue/i18n'

import { useDocumentFontStatus } from '@/app/editor/fonts/status'
import Tip from '@/components/ui/overlay/Tip.vue'

const fonts = useMessages('fonts')
const expanded = ref(false)
const { status, retrying, retry, selectAffectedNodes } = useDocumentFontStatus()
const issues = computed(() => status.value.issues)
const allDrawnAsSaved = computed(() =>
  issues.value.every((issue) => issue.status === 'saved-glyphs')
)
const tone = computed(() =>
  allDrawnAsSaved.value
    ? {
        banner: 'border-border bg-panel-secondary text-surface',
        divider: 'border-border',
        action: 'text-surface',
        hover: 'hover:bg-hover'
      }
    : {
        banner: 'border-warning-border bg-warning-bg text-warning',
        divider: 'border-warning-border',
        action: 'text-warning-action',
        hover: 'hover:bg-warning/20'
      }
)
const headline = computed(() => {
  const count = issues.value.length
  if (allDrawnAsSaved.value) {
    return count === 1 ? fonts.value.savedIssueFound : fonts.value.savedIssuesFound({ count })
  }
  return count === 1 ? fonts.value.issueFound : fonts.value.issuesFound({ count })
})

function savedGlyphsNote(issue: DocumentFontFaceStatus): string {
  return issue.substituteFamily
    ? fonts.value.drawsAsSaved({ family: issue.substituteFamily })
    : fonts.value.drawsAsSavedNoSubstitute
}
</script>

<template>
  <div
    v-if="issues.length > 0"
    data-test-id="font-status-banner"
    :class="tone.banner"
    class="border-b text-xs"
  >
    <div class="flex items-center gap-2 px-3 py-1.5">
      <icon-lucide-info v-if="allDrawnAsSaved" class="size-3.5 shrink-0" />
      <icon-lucide-triangle-alert v-else class="size-3.5 shrink-0" />
      <button
        type="button"
        data-test-id="font-status-toggle"
        class="min-w-0 flex-1 text-start font-medium"
        @click="expanded = !expanded"
      >
        {{ headline }}
      </button>
      <button
        type="button"
        data-test-id="font-status-select"
        :class="[tone.action, tone.hover]"
        class="shrink-0 rounded px-1.5 py-0.5 font-medium transition-colors"
        @click="selectAffectedNodes"
      >
        {{ fonts.selectAffectedLayers }}
      </button>
      <button
        type="button"
        data-test-id="font-status-retry"
        :class="[tone.action, tone.hover]"
        class="shrink-0 rounded px-1.5 py-0.5 font-medium transition-colors disabled:opacity-50"
        :disabled="retrying"
        @click="retry"
      >
        {{ retrying ? fonts.retrying : fonts.retry }}
      </button>
      <button
        type="button"
        :aria-label="expanded ? fonts.collapseIssues : fonts.expandIssues"
        :class="tone.hover"
        class="flex size-5 shrink-0 items-center justify-center rounded"
        @click="expanded = !expanded"
      >
        <icon-lucide-chevron-up v-if="expanded" class="size-3.5" />
        <icon-lucide-chevron-down v-else class="size-3.5" />
      </button>
    </div>

    <div v-if="expanded" :class="tone.divider" class="grid gap-1 border-t px-3 py-2">
      <div
        v-for="issue in issues"
        :key="`${issue.family}:${issue.name}`"
        data-test-id="font-status-issue"
        class="flex min-w-0 items-center gap-2"
      >
        <span class="min-w-0 flex-1 truncate">
          <strong>{{ issue.family }} {{ issue.name }}</strong>
          <template v-if="issue.status === 'saved-glyphs'">
            · {{ savedGlyphsNote(issue) }}
          </template>
          <template v-else-if="issue.substituteFamily"> → {{ issue.substituteFamily }} </template>
          <template v-else>— {{ fonts.noSubstitute }}</template>
          <Tip v-if="issue.reason === 'unsupported-format'" :label="fonts.unsupportedFormat">
            <span class="ms-1 opacity-75">· {{ fonts.unsupportedFormatShort }}</span>
          </Tip>
        </span>
        <span class="shrink-0 text-3xs opacity-75">
          {{
            issue.nodeIds.length === 1
              ? fonts.affectedLayer
              : fonts.affectedLayerCount({ count: issue.nodeIds.length })
          }}
        </span>
      </div>
    </div>
  </div>
</template>
