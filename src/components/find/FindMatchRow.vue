<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { FindMatch } from '@open-pencil/core'

import { useEditorStore } from '@/app/editor/active-store'
import { IconSquare, sceneNodeIcon } from '@/components/icons'
import { findRowTheme } from '@/theme/find'

import { besideName, matchExcerpt } from './rows'

const { match, current, tall } = defineProps<{
  match: FindMatch
  current: boolean
  /** Whether the row has a second line. */
  tall: boolean
}>()
const emit = defineEmits<{ open: [] }>()

const store = useEditorStore()
const excerpt = computed(() => matchExcerpt(match))
const node = computed(() => {
  void store.state.sceneVersion
  return store.graph.getNode(match.nodeId)
})
const beside = computed(() => {
  // The layer stays the same object when it or the one around it changes.
  void store.state.sceneVersion
  return tall && node.value ? besideName(node.value, store.graph) : ''
})
/** A text's words come before the name it was found by; any other layer is its name first. */
const nameSecond = computed(() => tall && match.kind === 'text')
const styles = computed(() =>
  tv(findRowTheme)({
    tall,
    component: match.kind === 'component' || match.kind === 'instance'
  })
)
</script>

<template>
  <button
    type="button"
    data-test-id="find-result"
    :class="styles.root()"
    :aria-current="current ? 'true' : undefined"
    @click="emit('open')"
  >
    <component
      :is="node ? sceneNodeIcon(node) : IconSquare"
      :class="styles.icon()"
      aria-hidden="true"
    />
    <span :class="styles.lines()">
      <span v-if="nameSecond" :class="styles.line()">{{ beside }}</span>
      <span :class="styles.line()"
        >{{ excerpt.before }}<span :class="styles.matched()">{{ excerpt.matched }}</span
        >{{ excerpt.after }}</span
      >
      <span v-if="tall && !nameSecond" :class="styles.line()">{{ beside }}</span>
    </span>
  </button>
</template>
