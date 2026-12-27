<script setup lang="ts">
import type { AgentModeKind } from '@/app/ai/agents/acp/modes'

/** The icon of a kind of agent mode; a mode of no known kind shows the plain shield. */
const { kind } = defineProps<{ kind: AgentModeKind | null }>()
</script>

<template>
  <icon-lucide-file-pen v-if="kind === 'edits'" aria-hidden="true" />
  <icon-lucide-list-checks v-else-if="kind === 'plan'" aria-hidden="true" />
  <icon-lucide-eye v-else-if="kind === 'reads'" aria-hidden="true" />
  <icon-lucide-shield-alert v-else-if="kind === 'never-asks'" aria-hidden="true" />
  <icon-lucide-shield v-else aria-hidden="true" />
</template>
