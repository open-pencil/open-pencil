<script setup lang="ts">
/**
 * OpenPencil's interface as a document, drawn from its Storybook stories: a page per component,
 * each set a story declares drawn in rows of its variants in every interaction state it shows,
 * and again at rest in the Light mode of the variables, as instances.
 */
import { omit } from 'es-toolkit/object'
import { defineComponent, h, type PropType } from 'vue'

import type { KitAbout, KitMarks, KitModules, KitState } from '../kit'
import { KitHost, type HostMarks } from '../vue/host'
import { KIT_STATES, storyPages, type KitRow, type StorySet } from '../vue/stories'

const { marks, modules } = defineProps<{
  marks: KitMarks
  modules: KitModules
  about: KitAbout
}>()

const pages = storyPages(modules)
const ROW_LABEL_WIDTH = 200

const columns = (set: StorySet): readonly (KitState | null)[] =>
  set.spec.states ? KIT_STATES : [null]

/** A variant's marks: what it is, its state and control, and its text properties and instances. */
function variantMarks(set: StorySet, row: KitRow, state: KitState | null): HostMarks {
  const { spec } = set
  const root = marks.variant(
    { ...row.properties, ...(state ? { State: state } : {}) },
    { state: state ?? undefined, behaviour: spec.behaviour, element: spec.element }
  )
  return {
    root: spec.root,
    // A disabled variant is drawn from its `disabled` arg, which the story renders.
    attributes: omit(root, ['disabled']),
    parts: [
      ...Object.entries(spec.text).map(([name, selector]) => ({
        selector,
        attributes: marks.text(name)
      })),
      ...spec.instances.map(({ selector, of, variant }) => ({
        selector,
        attributes: marks.instance(of, variant)
      }))
    ]
  }
}

/** An instance takes its layers from the variant it is of, so its parts mark nothing of their own. */
function instanceMarks(set: StorySet, row: KitRow): HostMarks {
  return {
    root: set.spec.root,
    attributes: marks.instance(set.name, {
      ...row.properties,
      ...(set.spec.states ? { State: 'Default' } : {})
    }),
    parts: []
  }
}

function argsOf(set: StorySet, row: KitRow, state: KitState | null): Record<string, unknown> {
  return { ...set.args, ...row.args, ...(state === 'Disabled' ? { disabled: true } : {}) }
}

/** One variant or instance: the story's render with its args, hosted with its marks. */
const Variant = defineComponent({
  props: {
    set: { type: Object as PropType<StorySet>, required: true },
    args: { type: Object as PropType<Record<string, unknown>>, required: true },
    hostMarks: { type: Object as PropType<HostMarks>, required: true }
  },
  setup: (props) => () =>
    h(KitHost, { marks: props.hostMarks, reka: props.set.spec.reka }, () =>
      h(props.set.draw(props.args))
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
              v-if="set.spec.states"
              class="flex"
              :style="{ paddingLeft: `${ROW_LABEL_WIDTH}px` }"
            >
              <div
                v-for="state in KIT_STATES"
                :key="state"
                class="flex shrink-0 items-center text-xs text-muted"
                :style="{ width: `${set.spec.cell.width}px` }"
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
                  :style="{ height: `${set.spec.cell.height}px` }"
                >
                  {{ row.label }}
                </div>
              </div>
              <div
                v-bind="marks.set(set.name, { columns: columns(set).length, cell: set.spec.cell })"
              >
                <template v-for="row in set.rows" :key="row.label">
                  <Variant
                    v-for="state in columns(set)"
                    :key="state ?? 'only'"
                    :set="set"
                    :args="argsOf(set, row, state)"
                    :host-marks="variantMarks(set, row, state)"
                  />
                </template>
              </div>
            </div>
          </div>
          <!-- Light draws the dark set's instances at rest, in the Light mode of the variables. -->
          <div v-bind="marks.mode('Light')" class="flex flex-col gap-2 rounded-xl bg-panel p-6">
            <h3 class="text-xs font-medium text-muted">Light</h3>
            <div v-if="set.spec.states" class="text-xs text-muted">Default</div>
            <div
              class="grid justify-items-start"
              :style="{
                gridTemplateColumns: `${set.spec.cell.width}px`,
                gridAutoRows: `${set.spec.cell.height}px`,
                alignItems: 'center'
              }"
            >
              <Variant
                v-for="row in set.rows"
                :key="row.label"
                :set="set"
                :args="argsOf(set, row, null)"
                :host-marks="instanceMarks(set, row)"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
