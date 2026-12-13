<script setup lang="ts">
/**
 * OpenPencil's interface as a document: a page per component, with each of its sets drawn in rows
 * of its variants in every interaction state it shows, and its variants again at rest in the
 * Light mode of the variables, as instances.
 */
import { defineComponent, type VNodeChild } from 'vue'

import type { KitAbout, KitMarks, KitModules } from '../kit'
import { appPages, type AppSet, type KitRow } from './sets'

const { marks, modules } = defineProps<{
  marks: KitMarks
  modules: KitModules
  about: KitAbout
}>()

const pages = appPages(modules)
const ROW_LABEL_WIDTH = 200

/** Renders what a set's `draw` returns, so the template can place it. */
const Drawn = defineComponent({
  props: { draw: { type: Function, required: true } },
  setup: (props) => () => (props.draw as () => VNodeChild)()
})

function variant(set: AppSet, row: KitRow, state?: (typeof set.states & {})[number]) {
  return () =>
    set.draw(
      row,
      marks.variant(
        { ...row.properties, ...(state ? { State: state } : {}) },
        { state, behaviour: set.behaviour, element: set.element }
      ),
      marks
    )
}

/**
 * An instance takes its layers from the component it is of, so its parts mark nothing of their
 * own: no text property and no instance inside it.
 */
const partsOfInstance = (): KitMarks => ({ ...marks, text: () => ({}), instance: () => ({}) })

function instance(set: AppSet, row: KitRow) {
  return () =>
    set.draw(
      row,
      marks.instance(set.name, {
        ...row.properties,
        ...(set.states ? { State: 'Default' } : {})
      }),
      partsOfInstance()
    )
}

const columns = (set: AppSet) => set.states ?? ['']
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
        <p class="text-lg text-muted">{{ page.description }}</p>
      </header>
      <div v-for="set in page.sets" :key="set.name" class="flex flex-col gap-8">
        <h2 v-if="page.sets.length > 1" class="text-sm font-medium text-muted">{{ set.name }}</h2>
        <div class="flex items-start gap-8">
          <div class="flex flex-col gap-2 rounded-xl bg-panel p-6">
            <h3 class="text-xs font-medium text-muted">Dark</h3>
            <div v-if="set.states" class="flex" :style="{ paddingLeft: `${ROW_LABEL_WIDTH}px` }">
              <div
                v-for="state in set.states"
                :key="state"
                class="flex shrink-0 items-center text-xs text-muted"
                :style="{ width: `${set.cell.width}px` }"
              >
                {{ state }}
              </div>
            </div>
            <div class="flex">
              <div class="flex shrink-0 flex-col" :style="{ width: `${ROW_LABEL_WIDTH}px` }">
                <div
                  v-for="row in set.rows"
                  :key="row.label"
                  class="flex items-center text-xs text-muted"
                  :style="{ height: `${set.cell.height}px` }"
                >
                  {{ row.label }}
                </div>
              </div>
              <div v-bind="marks.set(set.name, { columns: columns(set).length, cell: set.cell })">
                <template v-for="row in set.rows" :key="row.label">
                  <Drawn
                    v-for="state in columns(set)"
                    :key="state"
                    :draw="
                      variant(
                        set,
                        row,
                        set.states ? (state as (typeof set.states)[number]) : undefined
                      )
                    "
                  />
                </template>
              </div>
            </div>
          </div>
          <!-- Light draws the dark set's instances at rest, in the Light mode of the variables. -->
          <div v-bind="marks.mode('Light')" class="flex flex-col gap-2 rounded-xl bg-panel p-6">
            <h3 class="text-xs font-medium text-muted">Light</h3>
            <div v-if="set.states" class="text-xs text-muted">Default</div>
            <div
              class="grid justify-items-start"
              :style="{
                gridTemplateColumns: `${set.cell.width}px`,
                gridAutoRows: `${set.cell.height}px`,
                alignItems: 'center'
              }"
            >
              <Drawn v-for="row in set.rows" :key="row.label" :draw="instance(set, row)" />
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
