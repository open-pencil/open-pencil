<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { fillSwatchTrigger } from '@/components/ui/paint/swatch-trigger'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'

/** A 3D transform or perspective among a layer's effects, whose settings its icon opens. */
const { label, visible, expanded } = defineProps<{
  label: string
  visible: boolean
  expanded: boolean
}>()
const emit = defineEmits<{ toggle: []; visibility: [visible: boolean]; remove: [] }>()

const panels = useMessages('panels')
const previewButton = fillSwatchTrigger({ size: 'md', framed: true }).root()
</script>

<template>
  <div data-effect-group>
    <PanelItemRow>
      <Tip :label="expanded ? panels.collapseEffectSettings : panels.expandEffectSettings">
        <button
          type="button"
          :aria-expanded="expanded"
          :aria-label="expanded ? panels.collapseEffectSettings : panels.expandEffectSettings"
          :class="previewButton"
          @click="emit('toggle')"
        >
          <slot name="icon" />
        </button>
      </Tip>
      <button
        type="button"
        class="min-w-0 flex-1 cursor-pointer truncate text-start text-xs text-surface"
        :class="{ 'opacity-50': !visible }"
        @click="emit('toggle')"
      >
        {{ label }}
      </button>
      <template #rail>
        <IconButton :label="panels.toggleVisibility" @click="emit('visibility', !visible)">
          <icon-lucide-eye v-if="visible" class="size-3.5" />
          <icon-lucide-eye-off v-else class="size-3.5" />
        </IconButton>
        <IconButton :label="panels.removeEffect" @click="emit('remove')">
          <icon-lucide-minus class="size-3.5" />
        </IconButton>
      </template>
    </PanelItemRow>
    <div v-if="expanded" class="flex flex-col gap-1.5 py-2" data-slot="effect-settings">
      <slot />
    </div>
  </div>
</template>
