<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref } from 'vue'

import { errorMessage, isAbortError } from '@open-pencil/std/errors'
import { useMessages } from '@open-pencil/vue/i18n'

import type { ChatReference } from '@/app/ai/chat/references/link'
import { openReference, resolveReference } from '@/app/ai/chat/references/resolve'
import { foundSkills } from '@/app/ai/skills/library'
import { getActiveEditorStoreOrNull, useActiveEditorStoreRef } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { CHAT_NODES_LIVE } from '@/components/chat/tool/context'
import { chatReferenceTheme } from '@/components/chat/ui'
import { sceneNodeIcon } from '@/components/icons'

/**
 * A layer, page, skill, or command named in chat text. In the transcript it shows its target
 * when clicked; in the composer it is part of the text and only shows what it names. A command
 * has nothing to show, so it never acts as a button.
 */
const { reference, interactive: clickable = true } = defineProps<{
  reference: ChatReference
  interactive?: boolean
}>()
const interactive = computed(() => clickable && reference.kind !== 'command')

const ai = useMessages('ai')
const ui = chatReferenceTheme()
const live = inject(CHAT_NODES_LIVE, ref(true))
const activeStore = useActiveEditorStoreRef()

const resolved = computed(() => {
  const store = activeStore.value
  // The graph is not reactive; the scene version changes with every edit to it.
  void store?.state.sceneVersion
  const skillNames = new Set(foundSkills.value.skills.map((skill) => skill.name))
  return resolveReference(live.value ? (store ?? null) : null, reference, skillNames)
})

const label = computed(() =>
  reference.kind === 'skill'
    ? ai.value.openSkillSettings({ name: resolved.value.name })
    : ai.value.showNodeOnCanvas({ name: resolved.value.name })
)

/** What only the button form carries; the composer's span gets none of it. */
const buttonAttrs = computed(() =>
  interactive.value
    ? {
        type: 'button' as const,
        disabled: resolved.value.present ? undefined : true,
        'aria-label': label.value
      }
    : {}
)

/** Pointing at a layer's chip outlines the layer on the canvas, as the layers panel does. */
function hover(on: boolean) {
  const store = getActiveEditorStoreOrNull()
  if (!store || reference.kind !== 'node' || !resolved.value.present) return
  if (on) store.setHoveredNode(reference.id)
  else if (store.state.hoveredNodeId === reference.id) store.setHoveredNode(null)
}

onBeforeUnmount(() => hover(false))

async function open() {
  const store = getActiveEditorStoreOrNull()
  if (!store || !resolved.value.present) return
  try {
    await openReference(store, reference)
  } catch (error) {
    // A newer page switch supersedes this one.
    if (isAbortError(error)) return
    toast.error(
      notificationMessages.get().operationFailed({
        error: errorMessage(error)
      })
    )
  }
}
</script>

<template>
  <component
    :is="interactive ? 'button' : 'span'"
    v-bind="buttonAttrs"
    :class="ui.root()"
    :data-present="resolved.present"
    :data-reference-kind="reference.kind"
    data-slot="chat-reference"
    @click="interactive && void open()"
    @pointerenter="hover(true)"
    @pointerleave="hover(false)"
  >
    <component
      :is="sceneNodeIcon(resolved.node)"
      v-if="resolved.node"
      :class="ui.icon()"
      aria-hidden="true"
    />
    <icon-lucide-file v-else-if="reference.kind === 'page'" :class="ui.icon()" aria-hidden="true" />
    <icon-lucide-book-open
      v-else-if="reference.kind === 'skill'"
      :class="ui.icon()"
      aria-hidden="true"
    />
    <icon-lucide-square-slash
      v-else-if="reference.kind === 'command'"
      :class="ui.icon()"
      aria-hidden="true"
    />
    <icon-lucide-crosshair v-else :class="ui.icon()" aria-hidden="true" />
    <span :class="ui.label()">{{ resolved.name }}</span>
  </component>
</template>
