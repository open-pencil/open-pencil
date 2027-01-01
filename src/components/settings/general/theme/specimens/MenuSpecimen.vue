<script setup lang="ts">
import { formatShortcut } from '@open-pencil/vue/editor/commands'
import { useMessages } from '@open-pencil/vue/i18n'

import { useMenuCheckItemUI, useMenuUI, type MenuVariants } from '@/components/ui/menu/menu'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type MenuTone = NonNullable<MenuVariants['tone']>
type MenuJustify = NonNullable<MenuVariants['justify']>

const messages = useMessages('settings')
const menuMessages = useMessages('menu')
const theme = THEMED_COMPONENTS.menu
const copyShortcut = formatShortcut('Mod+C')
const pasteShortcut = formatShortcut('Mod+V')
const tones = variantValues<MenuTone>(theme, 'tone').map((tone) => ({
  tone,
  classes: useMenuUI(undefined, { tone })
}))
const justifies = variantValues<MenuJustify>(theme, 'justify').map((justify) => ({
  justify,
  classes: useMenuUI(undefined, { justify })
}))
const checks = useMenuCheckItemUI()
const menu = useMenuUI()
</script>

<template>
  <SpecimenGroup v-for="{ tone, classes } in tones" :key="tone" :label="`tone: ${tone}`">
    <div :class="classes.content" class="w-56">
      <div :class="classes.label">{{ messages.themeSampleHeading }}</div>
      <div :class="classes.item">
        <span class="flex items-center gap-2"
          ><icon-lucide-copy :class="classes.icon" />{{ menuMessages.copy }}</span
        >
        <span :class="classes.shortcut">{{ copyShortcut }}</span>
      </div>
      <div :class="classes.item" data-highlighted>
        <span class="flex items-center gap-2"
          ><icon-lucide-clipboard :class="classes.icon" />{{ menuMessages.paste }}</span
        >
        <span :class="classes.shortcut">{{ pasteShortcut }}</span>
      </div>
      <div :class="classes.item" data-disabled>
        {{ messages.themeSampleOption({ number: 3 }) }}
      </div>
      <div :class="classes.separator" />
      <div :class="classes.subTrigger">
        <span class="flex-1">{{ messages.themeSampleOption({ number: 4 }) }}</span>
        <icon-lucide-chevron-right data-direction="reading" :class="classes.icon" />
      </div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="justify">
    <div v-for="{ justify, classes } in justifies" :key="justify" :class="classes.content">
      <div :class="classes.item">
        {{ justify }}<span :class="classes.shortcut">{{ copyShortcut }}</span>
      </div>
      <div :class="classes.item">
        {{ messages.themeSampleOption({ number: 1 }) }}
        <span :class="classes.shortcut">{{ pasteShortcut }}</span>
      </div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="checked">
    <div :class="checks.content" class="w-48">
      <div :class="checks.item">
        <icon-lucide-check :class="[checks.indicator, checks.icon]" />
        {{ messages.themeSampleOption({ number: 1 }) }}
      </div>
      <div :class="checks.item" data-highlighted>
        {{ messages.themeSampleOption({ number: 2 }) }}
      </div>
      <div :class="checks.item">{{ messages.themeSampleOption({ number: 3 }) }}</div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="scroll">
    <div :class="menu.content" class="h-36 w-48">
      <div :class="menu.scrollRoot">
        <div :class="menu.scrollButton" data-edge="top">
          <icon-lucide-chevron-up class="size-3" />
        </div>
        <div :class="menu.scrollViewport">
          <div v-for="number in 8" :key="number" :class="menu.item">
            {{ messages.themeSampleOption({ number }) }}
          </div>
        </div>
        <div :class="menu.scrollButton" data-edge="bottom">
          <icon-lucide-chevron-down class="size-3" />
        </div>
      </div>
    </div>
  </SpecimenGroup>
</template>
