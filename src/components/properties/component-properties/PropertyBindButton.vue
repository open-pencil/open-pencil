<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'

import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'

import PropertyTypeIcon from './PropertyTypeIcon.vue'
import { usePropertyBinding, type BindableField } from './usePropertyBinding'

/** Section action that links an unbound field of a component layer to a property. */
const { field } = defineProps<{ field: BindableField }>()
const binding = usePropertyBinding(field)
const panels = useMessages('panels')
const menu = useMenuUI({ content: 'min-w-44' })
const itemMenu = useMenuUI(undefined, { justify: 'start' })
</script>

<template>
  <AppDropdownMenuRoot v-if="binding.available.value && !binding.definition.value">
    <DropdownMenuTrigger as-child>
      <IconButton
        :label="panels.applyComponentProperty({ field: binding.fieldLabel.value })"
        :disabled="!binding.editable.value"
        :data-property-bind="field"
      >
        <icon-lucide-link class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent side="bottom" align="end" :side-offset="4" :class="menu.content">
        <MenuScrollArea>
          <DropdownMenuItem :class="itemMenu.item" @select="binding.create()">
            <icon-lucide-plus :class="menu.icon" />
            {{ panels.createComponentProperty }}
          </DropdownMenuItem>
          <template v-if="binding.compatible.value.length">
            <DropdownMenuSeparator :class="menu.separator" />
            <DropdownMenuLabel :class="menu.label">{{ panels.properties }}</DropdownMenuLabel>
            <DropdownMenuItem
              v-for="definition in binding.compatible.value"
              :key="definition.id"
              :class="itemMenu.item"
              @select="binding.bind(definition.id)"
            >
              <PropertyTypeIcon :kind="definition.type" />
              {{ definition.name }}
            </DropdownMenuItem>
          </template>
        </MenuScrollArea>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </AppDropdownMenuRoot>
</template>
