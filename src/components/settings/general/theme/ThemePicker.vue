<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  RadioGroupItem,
  RadioGroupRoot
} from 'reka-ui'
import { tv } from 'tailwind-variants'

import { useMessages } from '@open-pencil/vue/i18n'

import type { ThemeDefinition } from '@/app/shell/theme/define'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import theme from '@/theme/settings/theme/picker'

import ThemePreview from './ThemePreview.vue'

/**
 * The themes of one appearance as cards to choose from, and a last card that starts a new theme or
 * imports one. Every theme can be duplicated as a start for one's own; themes a person made can
 * also be edited, exported, and deleted.
 */
const { label, themes, editable } = defineProps<{
  label: string
  themes: readonly ThemeDefinition[]
  /** Which themes a person made, and can change. */
  editable: (theme: ThemeDefinition) => boolean
}>()
const selected = defineModel<string>({ required: true })
const emit = defineEmits<{
  create: []
  import: []
  edit: [theme: ThemeDefinition]
  duplicate: [theme: ThemeDefinition]
  export: [theme: ThemeDefinition]
  delete: [theme: ThemeDefinition]
}>()

const messages = useMessages('settings')
const styles = tv(theme)()
const menu = useMenuUI({ item: 'justify-start gap-2' }, { justify: 'start' })

function select(value: unknown): void {
  if (typeof value === 'string') selected.value = value
}
</script>

<template>
  <RadioGroupRoot
    :model-value="selected"
    :aria-label="label"
    orientation="horizontal"
    :class="styles.root()"
    @update:model-value="select"
  >
    <div v-for="option in themes" :key="option.id" :class="styles.card()">
      <RadioGroupItem
        :value="option.id"
        :aria-label="option.name"
        :data-test-id="`settings-theme-${option.id}`"
        :class="styles.option()"
      >
        <ThemePreview :definition="option" />
      </RadioGroupItem>
      <div :class="styles.footer()">
        <span :class="styles.name()">{{ option.name }}</span>
        <AppDropdownMenuRoot>
          <DropdownMenuTrigger as-child>
            <IconButton :label="messages.themeActions" size="xs" :class="styles.actions()">
              <icon-lucide-ellipsis class="size-3.5" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="4" :class="menu.content">
              <MenuScrollArea>
                <DropdownMenuItem
                  v-if="editable(option)"
                  :class="menu.item"
                  @select="emit('edit', option)"
                >
                  <icon-lucide-pencil :class="menu.icon" />
                  {{ messages.themeEdit }}
                </DropdownMenuItem>
                <DropdownMenuItem :class="menu.item" @select="emit('duplicate', option)">
                  <icon-lucide-copy :class="menu.icon" />
                  {{ messages.themeDuplicate }}
                </DropdownMenuItem>
                <DropdownMenuItem
                  v-if="editable(option)"
                  :class="menu.item"
                  @select="emit('export', option)"
                >
                  <icon-lucide-download :class="menu.icon" />
                  {{ messages.themeExport }}
                </DropdownMenuItem>
                <DropdownMenuItem
                  v-if="editable(option)"
                  :class="[menu.item, 'text-error']"
                  @select="emit('delete', option)"
                >
                  <icon-lucide-trash-2 :class="menu.icon" />
                  {{ messages.themeDelete }}
                </DropdownMenuItem>
              </MenuScrollArea>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </AppDropdownMenuRoot>
      </div>
    </div>
    <AppDropdownMenuRoot>
      <DropdownMenuTrigger as-child>
        <button type="button" data-test-id="settings-theme-new" :class="styles.add()">
          <icon-lucide-plus :class="styles.addIcon()" />
          {{ messages.themeNew }}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent align="start" :side-offset="4" :class="menu.content">
          <MenuScrollArea>
            <DropdownMenuItem :class="menu.item" @select="emit('create')">
              <icon-lucide-palette :class="menu.icon" />
              {{ messages.themeNew }}
            </DropdownMenuItem>
            <DropdownMenuItem :class="menu.item" @select="emit('import')">
              <icon-lucide-upload :class="menu.icon" />
              {{ messages.themeImport }}
            </DropdownMenuItem>
          </MenuScrollArea>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </AppDropdownMenuRoot>
  </RadioGroupRoot>
</template>
