<script setup lang="ts">
import { ref } from 'vue'

import WorkspacePill from '../WorkspacePill.vue'

const log = ref<string[]>([])
const motion = ref<'playing' | 'paused'>('playing')
const record = (entry: string) => {
  log.value = [entry, ...log.value].slice(0, 4)
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="relative h-20 w-130 rounded-lg bg-canvas" data-test-id="pill-preview">
      <WorkspacePill
        mode="preview"
        document-name="Settings screen"
        shortcut="⌥⌘↩"
        @reset="record('reset')"
        @leave="record('leave')"
      />
    </div>
    <div class="relative h-20 w-130 rounded-lg bg-canvas" data-test-id="pill-with-motion">
      <WorkspacePill
        mode="preview"
        document-name="Hero motion"
        shortcut="⌥⌘↩"
        :motion="motion"
        @toggle-motion="motion = motion === 'playing' ? 'paused' : 'playing'"
        @reset="record('reset')"
        @leave="record('leave')"
      />
    </div>
    <div class="relative h-20 w-130 rounded-lg bg-canvas">
      <WorkspacePill
        mode="collapsed"
        document-name="Settings screen"
        shortcut="⌘\"
        toolbar="shown"
        @show-ui="record('show UI')"
      />
    </div>
    <ul class="text-xs text-muted" aria-label="Events">
      <li v-for="entry in log" :key="entry">{{ entry }}</li>
    </ul>
  </div>
</template>
