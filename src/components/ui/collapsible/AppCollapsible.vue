<script lang="ts">
import type { HTMLAttributes, VNode } from 'vue'

import type { ComponentUI } from '@/components/ui/types'
import type { CollapsibleTheme } from '@/theme/collapsible/collapsible'

export type AppCollapsibleUI = ComponentUI<CollapsibleTheme>

export interface AppCollapsibleProps {
  label?: string
  class?: HTMLAttributes['class']
  ui?: AppCollapsibleUI
}

export interface AppCollapsibleSlots {
  default?(): VNode[]
  label?(): VNode[]
  actions?(): VNode[]
}
</script>

<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { normalizeClass } from 'vue'

import { useCollapsibleUI } from './collapsible'

const { ui, class: className } = defineProps<AppCollapsibleProps>()
defineSlots<AppCollapsibleSlots>()
defineOptions({ inheritAttrs: false })

const open = defineModel<boolean>('open', { default: false })
const { styles } = useCollapsibleUI({
  ui: () => ({
    root: [ui?.root, normalizeClass(className)],
    header: ui?.header,
    trigger: ui?.trigger,
    icon: ui?.icon,
    label: ui?.label,
    actions: ui?.actions,
    content: ui?.content
  })
})
</script>

<template>
  <CollapsibleRoot v-bind="$attrs" v-model:open="open" data-slot="root" :class="styles.root">
    <div :class="styles.header">
      <CollapsibleTrigger :aria-label="label" :class="styles.trigger" data-slot="trigger">
        <icon-lucide-chevron-right
          data-direction="reading"
          :class="styles.icon"
          data-slot="icon"
          aria-hidden="true"
        />
        <span :class="styles.label" data-slot="label">
          <slot name="label">{{ label }}</slot>
        </span>
      </CollapsibleTrigger>
      <div v-if="$slots.actions" :class="styles.actions" data-slot="actions">
        <slot name="actions" />
      </div>
    </div>
    <CollapsibleContent :class="styles.content" data-slot="content">
      <slot />
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
