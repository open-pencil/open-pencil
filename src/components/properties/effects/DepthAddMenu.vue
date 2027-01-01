<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuTrigger
} from 'reka-ui'

import type { DepthControls } from '@open-pencil/vue/controls/depth'
import { useMessages } from '@open-pencil/vue/i18n'
import { useRetainedPopup } from '@open-pencil/vue/lifecycle/retention'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

import type { DepthEffect } from './depth'

/** Adds a 3D transform to the selection, or a perspective for the layers in it. */
const { depth } = defineProps<{ depth: DepthControls }>()
const emit = defineEmits<{ added: [effect: DepthEffect] }>()

const messages = useMessages('panels/depth')
const { open, portalActive } = useRetainedPopup()
const menu = useMenuUI({ content: 'min-w-40' })
const item = menuItem({ justify: 'start' })

function add(effect: DepthEffect) {
  if (effect === 'transform') depth.addTransform()
  else depth.addPerspective()
  emit('added', effect)
}
</script>

<template>
  <AppDropdownMenuRoot v-model:open="open">
    <DropdownMenuTrigger as-child>
      <IconButton :label="messages.add" data-property="add-depth">
        <icon-lucide-rotate-3d class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal v-if="portalActive">
      <DropdownMenuContent align="end" side="bottom" :side-offset="4" :class="menu.content">
        <DropdownMenuItem
          :class="item"
          :disabled="!depth.canTurn.value || depth.hasTransform.value"
          @select="add('transform')"
        >
          <icon-lucide-rotate-3d class="size-3.5" />
          {{ messages.transform }}
        </DropdownMenuItem>
        <DropdownMenuItem
          :class="item"
          :disabled="!depth.canHoldPerspective.value || depth.hasPerspective.value"
          @select="add('perspective')"
        >
          <icon-lucide-scan-eye class="size-3.5" />
          {{ messages.perspective }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </AppDropdownMenuRoot>
</template>
