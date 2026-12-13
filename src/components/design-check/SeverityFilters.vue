<script setup lang="ts">
import { Toggle, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import {
  DESIGN_ISSUE_SEVERITIES,
  type DesignIssueCounts,
  type DesignIssueSeverity
} from '@/app/editor/design-check/issues'
import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import { designCheck } from './ui'

const { counts, ignoredCount } = defineProps<{
  counts: DesignIssueCounts
  /** Findings in scope that their layers ignore. */
  ignoredCount: number
}>()
/** Severities whose issues are listed; toggling one hides or shows its issues. */
const visible = defineModel<DesignIssueSeverity[]>({ required: true })
/** Whether ignored findings are listed too. */
const showIgnored = defineModel<boolean>('showIgnored', { required: true })

const messages = useMessages('design-check')
const styles = designCheck()

const labels = computed<Record<DesignIssueSeverity, string>>(() => ({
  error: messages.value.errors,
  warning: messages.value.warnings,
  info: messages.value.suggestions
}))

function update(value: unknown) {
  const selected: unknown[] = Array.isArray(value) ? value : []
  visible.value = DESIGN_ISSUE_SEVERITIES.filter((severity) => selected.includes(severity))
}
</script>

<template>
  <div :class="styles.filters()">
    <ToggleGroupRoot
      type="multiple"
      :model-value="visible"
      :aria-label="messages.filterSeverities"
      :class="styles.filterGroup()"
      @update:model-value="update"
    >
      <Tip
        v-for="severity in DESIGN_ISSUE_SEVERITIES"
        :key="severity"
        as-child
        :label="messages.filterBySeverity({ severity: labels[severity] })"
      >
        <ToggleGroupItem
          :value="severity"
          :aria-label="`${labels[severity]}: ${counts[severity]}`"
          :class="styles.filter()"
        >
          <SeverityIcon :severity="severity" />
          {{ counts[severity] }}
        </ToggleGroupItem>
      </Tip>
    </ToggleGroupRoot>
    <!-- Ignored findings are listed on request, so the chip starts off, unlike the severities. -->
    <Tip v-if="ignoredCount > 0 || showIgnored" as-child :label="messages.showIgnored">
      <Toggle
        v-model="showIgnored"
        :aria-label="messages.ignoredIssues({ count: ignoredCount })"
        data-test-id="design-check-ignored-filter"
        :class="styles.filter()"
      >
        <icon-lucide-eye-off class="size-3" aria-hidden="true" />
        {{ ignoredCount }}
      </Toggle>
    </Tip>
  </div>
</template>
