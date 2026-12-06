<script setup lang="ts">
import { ref } from 'vue'

import { interactionStatesOf } from '@open-pencil/scene-graph/behaviours'
import type { BehaviourControl } from '@open-pencil/vue/controls/behaviour'

import BehaviourSection from '../BehaviourSection.vue'

const stateProperty = { id: 'state', name: 'State', values: ['On', 'Off'] }
const sizeProperty = { id: 'size', name: 'Size', values: ['Small', 'Large'] }
const interactionProperty = {
  id: 'interaction',
  name: 'Interaction',
  values: ['Default', 'Hover', 'Pressed', 'Disabled']
}
const thumbSlot = { id: 'thumb', name: 'Thumb', values: [] }
const trackSlot = { id: 'track', name: 'Track', values: [] }

const fast = { id: 'fast', name: 'Duration/Fast', collection: 'Motion', value: 0.15 }
const standard = {
  id: 'standard',
  name: 'Easing/Standard',
  collection: 'Motion',
  value: { easing: 'INOUT_CUBIC' as const }
}

const switchComplete = ref<BehaviourControl>({
  kind: 'switch',
  missing: [],
  recommended: [],
  transition: {
    duration: 0.15,
    easing: { easing: 'INOUT_CUBIC' },
    durationVariable: fast,
    easingVariable: null,
    timingVariables: [fast],
    easingVariables: [standard]
  },
  values: [
    {
      id: 'value',
      type: 'boolean',
      required: true,
      propertyId: 'state',
      on: 'On',
      off: 'Off',
      options: [stateProperty, sizeProperty]
    },
    {
      id: 'disabled',
      type: 'boolean',
      required: false,
      propertyId: null,
      options: [stateProperty, sizeProperty]
    }
  ],
  parts: [{ id: 'thumb', required: false, propertyId: 'thumb', options: [thumbSlot] }],
  states: {
    propertyId: 'interaction',
    available: interactionStatesOf('switch'),
    values: { rest: 'Default', hover: 'Hover', pressed: 'Pressed', disabled: 'Disabled' },
    options: [stateProperty, sizeProperty, interactionProperty]
  }
})
const sliderIncomplete = ref<BehaviourControl>({
  kind: 'slider',
  missing: ['thumb'],
  recommended: [],
  transition: null,
  values: [
    { id: 'value', type: 'number', min: 0, max: 100, step: 1, default: 50 },
    {
      id: 'disabled',
      type: 'boolean',
      required: false,
      propertyId: null,
      options: [stateProperty]
    }
  ],
  parts: [
    { id: 'track', required: true, propertyId: 'track', options: [trackSlot] },
    { id: 'range', required: false, propertyId: null, options: [trackSlot] },
    { id: 'thumb', required: true, propertyId: null, options: [] }
  ],
  states: {
    propertyId: null,
    available: interactionStatesOf('slider'),
    values: {},
    options: [interactionProperty]
  }
})
/** A plain rectangle made a component and given a Textarea behaviour: nothing to bind yet. */
const textareaBare = ref<BehaviourControl>({
  kind: 'textarea',
  missing: ['value'],
  recommended: [],
  transition: null,
  values: [
    { id: 'value', type: 'text', required: true, propertyId: null, options: [] },
    {
      id: 'filled',
      type: 'boolean',
      required: false,
      propertyId: null,
      options: []
    },
    {
      id: 'disabled',
      type: 'boolean',
      required: false,
      propertyId: null,
      options: []
    }
  ],
  parts: [],
  states: { propertyId: null, available: interactionStatesOf('textarea'), values: {}, options: [] }
})
const triggerSlot = { id: 'trigger', name: 'Trigger', values: [] }
const contentSlot = { id: 'content', name: 'Content', values: [] }
/** A dialog ready to preview that names no title, which it recommends. */
const dialogUntitled = ref<BehaviourControl>({
  kind: 'dialog',
  missing: [],
  recommended: ['title'],
  transition: null,
  values: [
    { id: 'open', type: 'boolean', required: false, propertyId: null, options: [] },
    { id: 'disabled', type: 'boolean', required: false, propertyId: null, options: [] }
  ],
  parts: [
    { id: 'trigger', required: true, propertyId: 'trigger', options: [triggerSlot, contentSlot] },
    { id: 'content', required: true, propertyId: 'content', options: [triggerSlot, contentSlot] },
    { id: 'title', required: false, propertyId: null, options: [triggerSlot, contentSlot] },
    { id: 'description', required: false, propertyId: null, options: [triggerSlot, contentSlot] }
  ],
  states: { propertyId: null, available: interactionStatesOf('dialog'), values: {}, options: [] }
})
/**
 * A menu with its trigger drawn but no content yet, whose states property is gone: one row to
 * bind first, and the states under More options.
 */
const menuUnfinished = ref<BehaviourControl>({
  kind: 'dropdownMenu',
  missing: ['content', 'states'],
  recommended: [],
  transition: null,
  values: [
    { id: 'open', type: 'boolean', required: false, propertyId: null, options: [] },
    { id: 'disabled', type: 'boolean', required: false, propertyId: null, options: [] }
  ],
  parts: [
    { id: 'trigger', required: true, propertyId: 'trigger', options: [triggerSlot, contentSlot] },
    { id: 'content', required: true, propertyId: null, options: [contentSlot] }
  ],
  states: {
    propertyId: null,
    available: interactionStatesOf('dropdownMenu'),
    values: {},
    options: [interactionProperty]
  }
})
const log = ref<string[]>([])
const record = (entry: string) => {
  log.value = [entry, ...log.value].slice(0, 4)
}
</script>

<template>
  <div class="flex items-start gap-6">
    <div
      v-for="(state, index) in [
        null,
        textareaBare,
        switchComplete,
        sliderIncomplete,
        dialogUntitled,
        menuUnfinished
      ]"
      :key="index"
      class="w-60 overflow-hidden rounded-lg border border-border bg-panel"
    >
      <BehaviourSection
        :behaviour="state"
        @add="record(`add ${$event}`)"
        @remove="record('remove')"
        @bind-value="(value, property) => record(`bind ${value} → ${property}`)"
        @map-value="(value, mapping) => record(`map ${value}: ${mapping.on}/${mapping.off}`)"
        @set-number="
          (value, settings) =>
            record(`${value}: ${settings.min}..${settings.max} by ${settings.step}`)
        "
        @bind-part="(part, property) => record(`bind ${part} → ${property}`)"
        @bind-states="(property) => record(`states → ${property}`)"
        @map-state="(state, value) => record(`${state} → ${value || 'default'}`)"
        @create-text="(value, name) => record(`create text ${name} for ${value}`)"
        @create-variant="(value, name) => record(`create ${name} variants for ${value}`)"
        @create-part="(part, name) => record(`create ${name} slot for ${part}`)"
      />
    </div>
    <ul class="text-xs text-muted" aria-label="Events">
      <li v-for="entry in log" :key="entry">{{ entry }}</li>
    </ul>
  </div>
</template>
