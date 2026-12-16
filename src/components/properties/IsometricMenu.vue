<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'

import type { IsometricFace } from '@open-pencil/core/geometry'
import { useMessages } from '@open-pencil/vue/i18n'
import { useRetainedPopup } from '@open-pencil/vue/lifecycle/retention'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

const emit = defineEmits<{ select: [face: IsometricFace | null] }>()

const panels = useMessages('panels')
const { open: popupOpen, portalActive } = useRetainedPopup()

const menuCls = useMenuUI({ content: 'min-w-40' })
const itemCls = menuItem()
</script>

<template>
  <AppDropdownMenuRoot v-model:open="popupOpen">
    <DropdownMenuTrigger as-child>
      <IconButton :label="panels.isometric" size="xs" data-test-id="isometric-menu">
        <icon-lucide-box class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal v-if="portalActive">
      <DropdownMenuContent align="end" side="bottom" :side-offset="4" :class="menuCls.content">
        <DropdownMenuItem
          data-test-id="isometric-top"
          :class="itemCls"
          @select="emit('select', 'top')"
        >
          {{ panels.isometricTop }}
        </DropdownMenuItem>
        <DropdownMenuItem
          data-test-id="isometric-left"
          :class="itemCls"
          @select="emit('select', 'left')"
        >
          {{ panels.isometricLeft }}
        </DropdownMenuItem>
        <DropdownMenuItem
          data-test-id="isometric-right"
          :class="itemCls"
          @select="emit('select', 'right')"
        >
          {{ panels.isometricRight }}
        </DropdownMenuItem>
        <DropdownMenuSeparator :class="menuCls.separator" />
        <DropdownMenuItem
          data-test-id="isometric-reset"
          :class="itemCls"
          @select="emit('select', null)"
        >
          {{ panels.isometricReset }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </AppDropdownMenuRoot>
</template>
