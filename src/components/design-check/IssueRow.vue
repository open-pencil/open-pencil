<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import type { IssueRowView } from './types'
import { designCheck } from './ui'

const { row } = defineProps<{ row: IssueRowView }>()
const emit = defineEmits<{
  open: []
  hover: [hovered: boolean]
  fix: []
  ignore: []
  restore: []
}>()

const messages = useMessages('design-check')
const styles = designCheck()
/** How many action buttons the row shows while hovered or focused: fix, then ignore or restore. */
const actionCount = computed(() => {
  if (row.missing) return row.action ? 1 : 0
  return row.action ? 2 : 1
})
</script>

<template>
  <!-- The row and its actions are sibling buttons: interactive controls must not nest. -->
  <li
    :class="styles.rowItem()"
    @mouseenter="emit('hover', true)"
    @mouseleave="emit('hover', false)"
    @focusin="emit('hover', true)"
    @focusout="emit('hover', false)"
  >
    <button
      type="button"
      :data-issue-id="row.issue?.id"
      :data-node-id="row.target.nodeId"
      :data-rule-id="row.target.ruleId"
      :data-ignored="row.ignored ? '' : undefined"
      :data-selected="row.selected ? '' : undefined"
      :data-missing="row.missing ? '' : undefined"
      :aria-current="row.selected ? 'true' : undefined"
      :class="styles.row({ actions: actionCount })"
      @click="emit('open')"
    >
      <component :is="row.layerIcon" :class="styles.rowIcon()" aria-hidden="true" />
      <Tip as-child :label="row.location ?? undefined">
        <span :class="styles.rowName()">
          {{ row.missing ? messages.missingLayer : row.layerName }}
          <span v-if="row.location" class="sr-only">, {{ row.location }}</span>
        </span>
      </Tip>
      <span v-if="row.hidden" :class="styles.rowTag()">{{ messages.hiddenLayer }}</span>
      <span v-if="row.pageLabel" :class="styles.rowTag()" data-slot="page">{{
        row.pageLabel
      }}</span>
      <span v-if="row.detail" :class="styles.rowDetail({ actions: actionCount })">
        <span
          v-if="row.swatch?.kind === 'color'"
          :class="styles.swatch()"
          :style="{ backgroundColor: row.swatch.color }"
          aria-hidden="true"
        />
        <span
          v-else-if="row.swatch?.kind === 'contrast'"
          :class="styles.contrastSwatch()"
          :style="{ backgroundColor: row.swatch.background, color: row.swatch.foreground }"
          data-contrast-sample
          aria-hidden="true"
        >
          Aa
        </span>
        <span :class="styles.rowDetailText()">{{ row.detail }}</span>
      </span>
    </button>
    <div :class="styles.rowActions()">
      <IconButton
        v-if="row.action"
        size="xs"
        :label="row.action.label"
        :class="styles.rowFix()"
        @click="emit('fix')"
      >
        <icon-lucide-link v-if="row.action.kind === 'bind-variable'" class="size-3" />
        <icon-lucide-frame v-else-if="row.action.kind === 'convert-to-frame'" class="size-3" />
        <icon-lucide-trash-2 v-else-if="row.action.kind === 'delete'" class="size-3" />
        <icon-lucide-wand-sparkles v-else class="size-3" />
      </IconButton>
      <IconButton
        v-if="!row.missing"
        size="xs"
        :label="row.ignored ? messages.restoreIssue : messages.ignoreIssue"
        :data-action="row.ignored ? 'restore' : 'ignore'"
        @click="row.ignored ? emit('restore') : emit('ignore')"
      >
        <icon-lucide-eye v-if="row.ignored" class="size-3" />
        <icon-lucide-eye-off v-else class="size-3" />
      </IconButton>
    </div>
  </li>
</template>
