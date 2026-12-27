<script setup lang="ts">
import { until } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { computed, nextTick, ref, useTemplateRef } from 'vue'

import type { Easing } from '@open-pencil/scene-graph'
import type { BehaviourKind, InteractionState } from '@open-pencil/scene-graph/behaviours'
import { linkTheme } from '@open-pencil/theme'
import type {
  BehaviourControl,
  BehaviourNumberControl,
  BehaviourPartControl,
  BehaviourValueControl
} from '@open-pencil/vue/controls/behaviour'
import { useMessages, useLocale } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import AddBehaviourPicker from './AddBehaviourPicker.vue'
import BehaviourRow from './BehaviourRow.vue'
import BehaviourStates from './BehaviourStates.vue'
import BehaviourTransition from './BehaviourTransition.vue'
import { useBehaviourLabels } from './labels'

/**
 * The behaviour of the selected main component: which control it acts as, the properties that
 * hold its values, and the slots that are its parts. Rows it needs, or already uses, come
 * first; the optional rest folds under More options. An empty row offers to create what it
 * needs.
 */
const { behaviour } = defineProps<{ behaviour: BehaviourControl | null }>()
const emit = defineEmits<{
  add: [kind: BehaviourKind]
  remove: []
  bindValue: [valueId: string, propertyId: string]
  bindText: [valueId: string, propertyId: string]
  mapValue: [valueId: string, mapping: { on: string; off: string }]
  setNumber: [valueId: string, settings: Omit<BehaviourNumberControl, 'id' | 'type'>]
  bindPart: [partId: string, propertyId: string]
  bindStates: [propertyId: string]
  mapState: [state: InteractionState, value: string]
  createText: [valueId: string, name: string]
  createVariant: [valueId: string, name: string]
  createPart: [partId: string, name: string]
  createStates: []
  addTransition: []
  removeTransition: []
  setTransition: [patch: { duration?: number; easing?: Easing }]
  bindTransition: [field: 'duration' | 'easing', variableId: string | null]
}>()
const behaviourMessages = useMessages('panels/behaviours')
const { locale } = useLocale()
const labels = useBehaviourLabels()

type Row = { part: BehaviourPartControl } | { value: BehaviourValueControl }
const rowOf = (row: Row) => ('part' in row ? row.part : row.value)

/**
 * A row comes first when the control needs it, uses it, keeps its own settings, or is better
 * with it, as a dialog is with a title.
 */
function first(row: BehaviourValueControl | BehaviourPartControl): boolean {
  if (behaviour?.recommended.includes(row.id)) return true
  return !('required' in row) || row.required || !!row.propertyId
}
/**
 * Whether a row belongs in the section. An unbound Disabled leaves its look to the states,
 * which add a Disabled variant, unless the component has a property to bind it to.
 */
function usable(row: BehaviourValueControl | BehaviourPartControl): boolean {
  if (row.id !== 'disabled' || !('options' in row) || row.propertyId) return true
  return row.options.length > 0 && !behaviour?.states.values.disabled
}
const rows = computed<Row[]>(() =>
  [
    ...(behaviour?.values.map((value) => ({ value })) ?? []),
    ...(behaviour?.parts.map((part) => ({ part })) ?? [])
  ].filter((row) => usable(rowOf(row)))
)
const mainRows = computed(() => rows.value.filter((row) => first(rowOf(row))))
const moreRows = computed(() => rows.value.filter((row) => !first(rowOf(row))))
/** States come first once drawn, or when there is nothing else to set up, as on a button. */
const statesFirst = computed(
  () =>
    !!behaviour?.states.propertyId ||
    !rows.value.some((row) => {
      const control = rowOf(row)
      return 'required' in control && control.required
    })
)
const moreOpen = ref(false)

function bind(row: Row, propertyId: string) {
  if ('part' in row) emit('bindPart', row.part.id, propertyId)
  else if (row.value.type === 'text') emit('bindText', row.value.id, propertyId)
  else emit('bindValue', row.value.id, propertyId)
}

function create(row: Row, name: string) {
  if ('part' in row) emit('createPart', row.part.id, name)
  else if (row.value.type === 'text') emit('createText', row.value.id, name)
  else emit('createVariant', row.value.id, name)
}

const kind = computed(() => (behaviour ? labels.value.kind(behaviour.kind) : null))

/** The name of a missing row: a part, the states, or a value. */
function missingName(control: BehaviourControl, id: string): string {
  if (control.parts.some((row) => row.id === id)) return labels.value.part(id)
  if (id === 'states') return behaviourMessages.value.behaviourStates
  return labels.value.valueOf(control.kind, id)
}

/** One piece of a status line: words of the sentence, or a row's name that leads to the row. */
type LinePart = { text: string; id?: string }

/**
 * A status line with each row's name as its own piece, in the order the language joins them:
 * "Still needed: " then "Track", " and ", "Thumb", then ".".
 */
function lineParts(
  control: BehaviourControl,
  ids: string[],
  message: (params: { names: string }) => string
): LinePart[] {
  // The message keeps its placeholder, so the names fall where each language puts them.
  const placeholder = '{names}'
  const [before = '', after = ''] = message({ names: placeholder }).split(placeholder)
  const names = new Intl.ListFormat(locale.value, { type: 'conjunction' }).formatToParts(
    ids.map((id) => missingName(control, id))
  )
  let index = 0
  const named = names.map((part): LinePart =>
    part.type === 'element' ? { text: part.value, id: ids[index++] } : { text: part.value }
  )
  return [{ text: before }, ...named, { text: after }]
}

/** What is left to bind, by row name, such as "Still needed: Track and Thumb." */
const nextStep = computed(() =>
  behaviour
    ? lineParts(behaviour, behaviour.missing, behaviourMessages.value.behaviourNextStep)
    : []
)

/**
 * Optional parts worth binding, such as "Recommended: Title.", which never keep the behaviour
 * from being ready.
 */
const recommendation = computed(() =>
  behaviour
    ? lineParts(behaviour, behaviour.recommended, behaviourMessages.value.behaviourRecommended)
    : []
)

const root = useTemplateRef<HTMLElement>('root')
const moreContent = useTemplateRef<HTMLElement>('moreContent')
const nameStyles = tv(linkTheme)().base({ class: 'inline font-normal text-current' })

/** Whether a row sits under More options, which must open before the row can be reached. */
function folded(id: string): boolean {
  if (id === 'states') return !statesFirst.value
  return moreRows.value.some((row) => rowOf(row).id === id)
}

/** Bring a named row into view and focus its field, opening More options first if it is there. */
async function goToRow(id: string) {
  if (folded(id)) {
    moreOpen.value = true
    // The collapsible mounts its content a few ticks after it opens.
    await until(moreContent).toBeTruthy({ timeout: 1000 })
  }
  await nextTick()
  const row = root.value?.querySelector<HTMLElement>(
    id === 'states' ? '[data-property="behaviour-states"]' : `[data-row="${CSS.escape(id)}"]`
  )
  row?.scrollIntoView({ block: 'nearest' })
  row
    ?.querySelector<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')
    ?.focus({ preventScroll: true })
}
</script>

<template>
  <PanelSection :label="behaviourMessages.behaviour" :empty="!behaviour">
    <template #actions>
      <AddBehaviourPicker v-if="!behaviour" @add="emit('add', $event)" />
      <IconButton v-else :label="behaviourMessages.removeBehaviour" @click="emit('remove')">
        <icon-lucide-minus class="size-3.5" />
      </IconButton>
    </template>

    <div v-if="behaviour && kind" ref="root" class="flex flex-col gap-2" data-property="behaviour">
      <div class="flex items-center gap-1.5 text-xs text-surface">
        <icon-lucide-mouse-pointer-click class="size-3.5 shrink-0 text-component" />
        <span class="min-w-0 flex-1 truncate font-medium">{{ kind.label }}</span>
        <span
          v-if="!behaviour.missing.length"
          class="flex h-5 shrink-0 items-center gap-1 rounded bg-panel-field px-1.5 text-3xs text-muted"
        >
          <icon-lucide-check class="size-3 text-success" />
          {{ behaviourMessages.behaviourComplete }}
        </span>
      </div>

      <p
        v-if="behaviour.missing.length"
        role="status"
        class="flex items-start gap-1.5 rounded bg-warning/10 px-1.5 py-1 text-2xs leading-4 text-warning"
        data-property="behaviour-missing"
      >
        <SeverityIcon severity="warning" class="mt-0.5 shrink-0" />
        <span>
          <template v-for="(part, index) in nextStep" :key="index">
            <button
              v-if="part.id"
              type="button"
              :class="nameStyles"
              :data-row-link="part.id"
              @click="goToRow(part.id)"
            >
              {{ part.text }}
            </button>
            <template v-else>{{ part.text }}</template>
          </template>
        </span>
      </p>
      <p
        v-if="behaviour.recommended.length"
        class="flex items-start gap-1.5 rounded bg-panel-field px-1.5 py-1 text-2xs leading-4 text-muted"
        data-property="behaviour-recommended"
      >
        <SeverityIcon severity="info" class="mt-0.5 shrink-0" />
        <span>
          <template v-for="(part, index) in recommendation" :key="index">
            <button
              v-if="part.id"
              type="button"
              :class="nameStyles"
              :data-row-link="part.id"
              @click="goToRow(part.id)"
            >
              {{ part.text }}
            </button>
            <template v-else>{{ part.text }}</template>
          </template>
        </span>
      </p>

      <BehaviourRow
        v-for="row in mainRows"
        :key="rowOf(row).id"
        :kind="behaviour.kind"
        :row="row"
        @bind="bind(row, $event)"
        @create="create(row, $event)"
        @map-value="emit('mapValue', rowOf(row).id, $event)"
        @set-number="emit('setNumber', rowOf(row).id, $event)"
      />
      <BehaviourStates
        v-if="statesFirst"
        :states="behaviour.states"
        @bind="emit('bindStates', $event)"
        @map="(state, value) => emit('mapState', state, value)"
        @create="emit('createStates')"
      />

      <BehaviourTransition
        :transition="behaviour.transition"
        @add="emit('addTransition')"
        @remove="emit('removeTransition')"
        @set="emit('setTransition', $event)"
        @bind="(field, variableId) => emit('bindTransition', field, variableId)"
      />

      <AppCollapsible
        v-if="moreRows.length || !statesFirst"
        v-model:open="moreOpen"
        :label="behaviourMessages.behaviourMoreOptions"
        :ui="{ trigger: 'text-2xs text-muted hover:text-surface', icon: 'size-3' }"
        data-property="behaviour-more"
      >
        <div ref="moreContent" class="flex flex-col gap-2 pt-2">
          <BehaviourRow
            v-for="row in moreRows"
            :key="rowOf(row).id"
            :kind="behaviour.kind"
            :row="row"
            @bind="bind(row, $event)"
            @create="create(row, $event)"
            @map-value="emit('mapValue', rowOf(row).id, $event)"
          />
          <BehaviourStates
            v-if="!statesFirst"
            :states="behaviour.states"
            @bind="emit('bindStates', $event)"
            @map="(state, value) => emit('mapState', state, value)"
            @create="emit('createStates')"
          />
        </div>
      </AppCollapsible>
    </div>
  </PanelSection>
</template>
