<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  type AcceptableValue
} from 'reka-ui'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import {
  setDesignCheckPreset,
  setDesignIssuesOnCanvas,
  turnOnDesignCheckRules
} from '@/app/settings/preferences/apply'
import { appPreferences, DESIGN_CHECK_PRESETS } from '@/app/settings/preferences/store'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropdownMenuCheckboxItem from '@/components/ui/menu/AppDropdownMenuCheckboxItem.vue'
import AppDropdownMenuRadioItem from '@/components/ui/menu/AppDropdownMenuRadioItem.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuCheckItemUI, useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'

import { usePresetLabels } from './usePresetLabels'

const messages = useMessages('design-check')
const presetLabels = usePresetLabels()
const menuCls = useMenuUI({ content: 'min-w-56' })
const checkMenu = useMenuCheckItemUI()
const preferences = computed(() => appPreferences.value.designCheck)

const presetModel = computed({
  get: () => preferences.value.preset,
  set: (value: AcceptableValue) => {
    const preset = DESIGN_CHECK_PRESETS.find((candidate) => candidate === value)
    if (preset) setDesignCheckPreset(preset)
  }
})
</script>

<template>
  <AppDropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <IconButton size="xs" :label="messages.rules">
        <icon-lucide-settings-2 class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent side="bottom" align="end" :side-offset="4" :class="menuCls.content">
        <MenuScrollArea>
          <DropdownMenuLabel :class="menuCls.label">{{ messages.rules }}</DropdownMenuLabel>
          <DropdownMenuRadioGroup v-model="presetModel">
            <AppDropdownMenuRadioItem
              v-for="preset in DESIGN_CHECK_PRESETS"
              :key="preset"
              :value="preset"
            >
              {{ presetLabels[preset] }}
            </AppDropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <template v-if="preferences.disabledRules.length > 0">
            <DropdownMenuSeparator :class="menuCls.separator" />
            <DropdownMenuItem :class="checkMenu.item" @select="turnOnDesignCheckRules">
              {{ messages.turnOnRules({ count: preferences.disabledRules.length }) }}
            </DropdownMenuItem>
          </template>
          <DropdownMenuSeparator :class="menuCls.separator" />
          <AppDropdownMenuCheckboxItem
            :model-value="preferences.showOnCanvas"
            @update:model-value="setDesignIssuesOnCanvas"
          >
            {{ messages.showOnCanvas }}
          </AppDropdownMenuCheckboxItem>
        </MenuScrollArea>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </AppDropdownMenuRoot>
</template>
