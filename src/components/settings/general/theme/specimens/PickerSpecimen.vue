<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import { usePickerUI } from '@/components/ui/select/ui'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type PickerDensity = 'compact' | 'comfortable'
type PickerLayout = 'list' | 'grid' | 'gallery'

/** Thumbnails stand for icons or pictures; a picker shows its own. */
const GRID_ITEMS = 16
const GALLERY_ITEMS = 6

/**
 * The list a picker opens beside the properties panel, drawn in place. The grid and gallery
 * layouts set a fixed height for browsing many results; here it fits its sample instead.
 */
const FIT_HEIGHT = { content: 'h-auto max-w-full' }

const messages = useMessages('settings')
const common = useMessages('common')
const theme = THEMED_COMPONENTS.picker
const densities = variantValues<PickerDensity>(theme, 'density').map((density) => ({
  density,
  classes: usePickerUI({ variants: { density } }).classes
}))
const layouts = variantValues<PickerLayout>(theme, 'layout')
  .filter((layout) => layout !== 'list')
  .map((layout) => ({
    layout,
    count: layout === 'grid' ? GRID_ITEMS : GALLERY_ITEMS,
    classes: usePickerUI({ variants: { layout }, ui: FIT_HEIGHT }).classes
  }))
const { classes: picker } = usePickerUI()
</script>

<template>
  <SpecimenGroup
    v-for="{ density, classes } in densities"
    :key="density"
    :label="`density: ${density}`"
  >
    <div :class="classes.content">
      <div :class="classes.header">
        <h3 :class="classes.title">{{ messages.themeSampleHeading }}</h3>
        <IconButton :label="common.close"><icon-lucide-x class="size-3.5" /></IconButton>
      </div>
      <div :class="classes.search">
        <icon-lucide-search :class="classes.searchIcon" />
        <input :class="classes.input" :placeholder="common.search" :aria-label="common.search" />
      </div>
      <div :class="classes.list">
        <div :class="classes.group">
          <div :class="classes.groupLabel">{{ messages.themeSampleLabel }}</div>
          <div
            v-for="number in 3"
            :key="number"
            :class="classes.item"
            :data-highlighted="number === 2 || undefined"
          >
            <span :class="classes.leading"><icon-lucide-component class="size-3.5" /></span>
            <span :class="classes.text">
              <span :class="classes.label">{{ messages.themeSampleOption({ number }) }}</span>
              <span v-if="density === 'comfortable'" :class="classes.description">{{
                messages.themeSampleText
              }}</span>
            </span>
            <icon-lucide-check v-if="number === 1" :class="classes.check" />
          </div>
          <div :class="classes.item" data-disabled>
            <span :class="classes.leading"><icon-lucide-component class="size-3.5" /></span>
            <span :class="classes.text">
              <span :class="classes.label">{{ messages.themeSampleOption({ number: 4 }) }}</span>
            </span>
          </div>
        </div>
      </div>
      <div :class="classes.footer">
        <div class="px-2 py-1 text-2xs text-muted">{{ messages.themeSampleAction }}</div>
      </div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup
    v-for="{ layout, count, classes } in layouts"
    :key="layout"
    :label="`layout: ${layout}`"
  >
    <div :class="classes.content">
      <div :class="classes.search">
        <icon-lucide-search :class="classes.searchIcon" />
        <input :class="classes.input" :placeholder="common.search" :aria-label="common.search" />
      </div>
      <div :class="classes.list">
        <div :class="classes.group">
          <div :class="classes.groupLabel">{{ messages.themeSampleLabel }}</div>
          <div
            v-for="number in count"
            :key="number"
            :class="classes.item"
            :data-selected="number === 1 || undefined"
            :data-highlighted="number === 2 || undefined"
          >
            <span :class="classes.leading"><icon-lucide-image class="size-3.5" /></span>
            <span :class="classes.text">
              <span :class="classes.label">{{ messages.themeSampleOption({ number }) }}</span>
            </span>
          </div>
        </div>
      </div>
      <div :class="classes.footer">
        <div class="px-2 py-1 text-2xs text-muted">
          {{ messages.themeSampleOption({ number: 2 }) }}
        </div>
      </div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="loading · empty">
    <div :class="picker.content">
      <div :class="picker.list" class="pt-2">
        <div :class="picker.group" class="flex flex-col gap-1">
          <span v-for="index in 3" :key="index" :class="picker.placeholder" />
        </div>
      </div>
    </div>
    <div :class="picker.content">
      <div :class="picker.list" class="pt-2">
        <p :class="picker.empty">{{ common.noResults }}</p>
      </div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="setup">
    <div :class="picker.content">
      <div :class="picker.header">
        <h3 :class="picker.title">{{ messages.themeSampleHeading }}</h3>
      </div>
      <div :class="picker.setup">
        <p class="text-xs text-muted">{{ messages.themeSampleText }}</p>
      </div>
    </div>
  </SpecimenGroup>
</template>
