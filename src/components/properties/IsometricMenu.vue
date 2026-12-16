<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'

import type { IsometricFace } from '@open-pencil/core/geometry'
import { useMessages } from '@open-pencil/vue/i18n'
import { useRetainedPopup } from '@open-pencil/vue/lifecycle/retention'

import { IconSkew, ISOMETRIC_FACE_ICONS } from '@/components/icons/skew'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'

const { face, skewed, skewShown } = defineProps<{
  /** The face the whole selection lies on. */
  face: IsometricFace | null
  skewed: boolean
  skewShown: boolean
}>()
const emit = defineEmits<{ select: [face: IsometricFace | null]; showSkew: [] }>()

const panels = useMessages('panels')
const commands = useMessages('commands')
const { open: popupOpen, portalActive } = useRetainedPopup()

const FACES = [
  { face: 'top', label: 'isometricTop' },
  { face: 'left', label: 'isometricLeft' },
  { face: 'right', label: 'isometricRight' }
] as const

const menuCls = useMenuUI({ content: 'min-w-40' })
const itemCls = menuItem({ justify: 'start', class: 'relative pl-7' })

// The menu hands focus back to its button as it closes; the Skew field asked for takes it instead.
let wantsSkew = false
function closed(event: Event) {
  if (!wantsSkew) return
  wantsSkew = false
  event.preventDefault()
  emit('showSkew')
}
</script>

<template>
  <AppDropdownMenuRoot v-model:open="popupOpen">
    <DropdownMenuTrigger as-child>
      <IconButton
        :label="panels.isometric"
        size="xs"
        :active="face !== null"
        data-test-id="isometric-menu"
      >
        <icon-lucide-box class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal v-if="portalActive">
      <DropdownMenuContent
        align="end"
        side="bottom"
        :side-offset="4"
        :class="menuCls.content"
        @close-auto-focus="closed"
      >
        <MenuScrollArea>
          <DropdownMenuRadioGroup :model-value="face ?? undefined">
            <DropdownMenuRadioItem
              v-for="item in FACES"
              :key="item.face"
              :value="item.face"
              :data-test-id="`isometric-${item.face}`"
              :class="itemCls"
              @select="emit('select', item.face)"
            >
              <DropdownMenuItemIndicator class="absolute inset-s-2">
                <icon-lucide-check class="size-3.5" />
              </DropdownMenuItemIndicator>
              <component :is="ISOMETRIC_FACE_ICONS[item.face]" class="size-3.5" />
              {{ commands[item.label] }}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator :class="menuCls.separator" />
          <DropdownMenuItem
            data-test-id="isometric-flat"
            :class="itemCls"
            :disabled="!skewed"
            @select="emit('select', null)"
          >
            <icon-lucide-square class="size-3.5" />
            {{ commands.isometricFlat }}
          </DropdownMenuItem>
          <DropdownMenuItem
            v-if="!skewShown"
            data-test-id="isometric-skew"
            :class="itemCls"
            @select="wantsSkew = true"
          >
            <IconSkew class="size-3.5" />
            {{ panels.skewAngle }}
          </DropdownMenuItem>
        </MenuScrollArea>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </AppDropdownMenuRoot>
</template>
