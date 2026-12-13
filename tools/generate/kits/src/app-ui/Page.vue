<script setup lang="ts">
/**
 * OpenPencil's interface as a document, drawn from its Storybook stories: a page per component,
 * each set a story declares drawn in rows of its variants in every interaction state it shows,
 * and again at rest in the Light mode of the variables, as instances.
 */
import { defineComponent, h, type PropType } from 'vue'

import type { HostMarks } from '../dom/host'
import type { KitAbout, KitMarks, KitModules } from '../kit'
import {
  storyPages,
  variantArgs,
  variantInstanceMarks,
  variantMarks,
  type StorySet
} from '../stories'
import { drawStory, KitHost } from '../vue/host'

const { marks, stories } = defineProps<{
  marks: KitMarks
  modules: KitModules
  about: KitAbout
  stories: KitModules
}>()

const pages = storyPages(stories)
const ROW_LABEL_WIDTH = 200

/** One variant or instance: the story's render with its args, hosted with its marks. */
const Variant = defineComponent({
  props: {
    set: { type: Object as PropType<StorySet>, required: true },
    args: { type: Object as PropType<Record<string, unknown>>, required: true },
    hostMarks: { type: Object as PropType<HostMarks>, required: true }
  },
  setup: (props) => () =>
    h(KitHost, { marks: props.hostMarks, reka: props.set.spec.reka }, () =>
      h(drawStory(props.set.drawing, props.args))
    )
})
</script>

<template>
  <div class="flex flex-col gap-16">
    <section
      v-for="page in pages"
      :key="page.title"
      v-bind="marks.page(page.title)"
      class="flex w-max min-w-320 flex-col gap-12 bg-canvas p-16 text-surface"
    >
      <header class="flex max-w-2xl flex-col gap-3">
        <h1 class="text-4xl font-semibold tracking-tight">{{ page.title }}</h1>
        <p v-if="page.description" class="text-lg text-muted">{{ page.description }}</p>
      </header>
      <div v-for="set in page.sets" :key="set.name" class="flex flex-col gap-8">
        <h2 v-if="page.sets.length > 1" class="text-sm font-medium text-muted">{{ set.name }}</h2>
        <div class="flex items-start gap-8">
          <div class="flex flex-col gap-2 rounded-xl bg-panel p-6">
            <h3 class="text-xs font-medium text-muted">Dark</h3>
            <div
              v-if="set.columns.length > 1"
              class="flex"
              :style="{ paddingLeft: `${ROW_LABEL_WIDTH}px` }"
            >
              <div
                v-for="column in set.columns"
                :key="column.label"
                class="flex shrink-0 items-center text-xs text-muted"
                :style="{ width: `${set.spec.cell?.width}px` }"
              >
                {{ column.label }}
              </div>
            </div>
            <div class="flex">
              <div class="flex shrink-0 flex-col" :style="{ width: `${ROW_LABEL_WIDTH}px` }">
                <div
                  v-for="row in set.rows"
                  :key="row.label"
                  class="flex items-center text-xs text-muted"
                  :style="{ height: `${set.spec.cell?.height}px` }"
                >
                  {{ row.label || 'Default' }}
                </div>
              </div>
              <div
                v-bind="
                  marks.set(set.name, {
                    columns: set.columns.length,
                    cell: set.spec.cell,
                    align: set.spec.align
                  })
                "
              >
                <template v-for="row in set.rows" :key="row.label">
                  <Variant
                    v-for="column in set.columns"
                    :key="column.label"
                    :set="set"
                    :args="variantArgs(set, row, column)"
                    :host-marks="variantMarks(marks, set, row, column)"
                  />
                </template>
              </div>
            </div>
          </div>
          <!-- Light draws the dark set's instances at rest, in the Light mode of the variables. -->
          <div v-bind="marks.mode('Light')" class="flex flex-col gap-2 rounded-xl bg-panel p-6">
            <h3 class="text-xs font-medium text-muted">Light</h3>
            <div v-if="set.columns[0].label" class="text-xs text-muted">
              {{ set.columns[0].label }}
            </div>
            <div
              class="grid justify-items-start"
              :style="{
                gridTemplateColumns: `${set.spec.cell?.width}px`,
                gridAutoRows: `${set.spec.cell?.height}px`,
                alignItems: 'center'
              }"
            >
              <Variant
                v-for="row in set.rows"
                :key="row.label"
                :set="set"
                :args="variantArgs(set, row, set.columns[0])"
                :host-marks="variantInstanceMarks(marks, set, row)"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
