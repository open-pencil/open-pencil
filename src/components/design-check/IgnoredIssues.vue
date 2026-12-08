<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import type { IgnoredRowView } from './types'
import { designCheck } from './ui'

const { rows } = defineProps<{ rows: IgnoredRowView[] }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{
  openRow: [row: IgnoredRowView]
  restore: [row: IgnoredRowView]
}>()

const messages = useMessages('design-check')
const styles = designCheck()
</script>

<template>
  <AppCollapsible
    v-model:open="open"
    data-test-id="design-check-ignored"
    :ui="{
      root: styles.ignored(),
      header: styles.groupHeader(),
      trigger: styles.groupTrigger(),
      icon: styles.chevron(),
      label: styles.groupLabel()
    }"
  >
    <template #label>
      <icon-lucide-bell-off class="size-3 text-muted" aria-hidden="true" />
      <span :class="styles.ignoredTitle()">{{
        messages.ignoredIssues({ count: rows.length })
      }}</span>
    </template>
    <ul :class="styles.ignoredList()">
      <li v-for="row in rows" :key="row.key" :class="styles.rowItem()">
        <button
          type="button"
          :data-node-id="row.ignore.nodeId"
          :data-rule-id="row.ignore.ruleId"
          :class="styles.row()"
          @click="emit('openRow', row)"
        >
          <component :is="row.layerIcon" :class="styles.rowIcon()" aria-hidden="true" />
          <Tip as-child :label="row.location ?? undefined">
            <span :class="styles.rowName()">
              {{ row.layerName }}
              <span v-if="row.location" class="sr-only">, {{ row.location }}</span>
            </span>
          </Tip>
          <span v-if="row.pageLabel" :class="styles.rowTag()">{{ row.pageLabel }}</span>
          <span :class="styles.rowDetail()">
            <span :class="styles.rowDetailText()">{{ row.ruleTitle }}</span>
          </span>
        </button>
        <div :class="styles.rowActions()">
          <Tip as-child :label="messages.restoreIssue">
            <button
              type="button"
              :aria-label="messages.restoreIssue"
              :class="styles.rowAction()"
              @click="emit('restore', row)"
            >
              <icon-lucide-bell class="size-3" aria-hidden="true" />
            </button>
          </Tip>
        </div>
      </li>
    </ul>
  </AppCollapsible>
</template>
