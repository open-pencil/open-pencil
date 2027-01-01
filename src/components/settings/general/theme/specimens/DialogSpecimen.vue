<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import { useDialogUI, type DialogUI, type DialogVariants } from '@/components/ui/dialog/ui'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type DialogSize = NonNullable<DialogVariants['size']>
type DialogHeight = NonNullable<DialogVariants['height']>

/**
 * A dialog drawn in place rather than opened: its content stays in the flow and no wider than the
 * column. A fixed height is capped so the tall heights still show as fixed without filling the window.
 */
const IN_PLACE: DialogUI = {
  overlay: 'absolute',
  content: 'static max-w-full translate-x-0 translate-y-0'
}
const CAPPED: DialogUI = {
  overlay: 'absolute',
  content: 'static max-h-48 max-w-full translate-x-0 translate-y-0'
}
/** Over its overlay, which covers the group rather than the window. */
const OVERLAID: DialogUI = {
  overlay: 'absolute',
  content: 'relative max-w-full translate-x-0 translate-y-0'
}

const messages = useMessages('settings')
const common = useMessages('common')
const theme = THEMED_COMPONENTS.dialog
const dialog = useDialogUI(IN_PLACE)
const overlaid = useDialogUI(OVERLAID, { size: 'sm' })
const sizes = variantValues<DialogSize>(theme, 'size').map((size) => ({
  size,
  classes: useDialogUI(IN_PLACE, { size })
}))
const heights = variantValues<DialogHeight>(theme, 'height').map((height) => ({
  height,
  classes: useDialogUI(CAPPED, { size: 'sm', height })
}))
</script>

<template>
  <SpecimenGroup label="parts" layout="column">
    <div :class="dialog.content">
      <header :class="dialog.header">
        <div :class="dialog.heading">
          <h2 :class="dialog.title">{{ messages.themeSampleHeading }}</h2>
          <p :class="dialog.description" class="mt-0.5">{{ messages.themeSampleText }}</p>
        </div>
        <button type="button" :class="dialog.close" :aria-label="common.close">
          <icon-lucide-x class="size-4" />
        </button>
      </header>
      <div :class="dialog.body">{{ messages.themeSampleText }}</div>
      <footer :class="dialog.footer">
        <div :class="dialog.footerStart">
          <AppButton color="error" variant="ghost" size="sm">{{
            messages.themeSampleAction
          }}</AppButton>
        </div>
        <AppButton variant="outline" size="sm">{{ common.cancel }}</AppButton>
        <AppButton color="primary" variant="solid" size="sm">{{ common.save }}</AppButton>
      </footer>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="overlay" layout="column">
    <div class="relative flex w-full justify-center overflow-hidden rounded p-4">
      <div :class="overlaid.overlay" />
      <div :class="overlaid.content">
        <header :class="dialog.header">
          <h2 :class="dialog.title">{{ messages.themeSampleHeading }}</h2>
        </header>
        <div :class="dialog.body">{{ messages.themeSampleText }}</div>
      </div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="size" layout="column">
    <div v-for="{ size, classes } in sizes" :key="size" :class="classes.content">
      <header :class="classes.header">
        <h2 :class="classes.title">{{ size }}</h2>
      </header>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="height" layout="column">
    <div v-for="{ height, classes } in heights" :key="height" :class="classes.content">
      <header :class="classes.header">
        <h2 :class="classes.title">{{ height }}</h2>
      </header>
      <div :class="classes.body">{{ messages.themeSampleText }}</div>
    </div>
  </SpecimenGroup>
</template>
