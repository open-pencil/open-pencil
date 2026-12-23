<script setup lang="ts">
import { computed } from 'vue'

import { BLACK } from '@open-pencil/core/constants'
import { automaticUnderline } from '@open-pencil/core/text'
import type {
  Fill,
  SceneNode,
  TextDecoration,
  TextDecorationStyle,
  TextLength
} from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { panelFieldBase } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'
import { useRetainedPopup } from '@open-pencil/vue/lifecycle/retention'

import ColorPicker from '@/components/ColorPicker/ColorPicker.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import PaintField from '@/components/inputs/PaintField.vue'
import PaintValue from '@/components/properties/paint/PaintValue.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSelectContent from '@/components/ui/select/AppSelectContent.vue'
import AppSelectItem from '@/components/ui/select/AppSelectItem.vue'
import AppSelectRoot from '@/components/ui/select/AppSelectRoot.vue'
import SelectFieldTrigger from '@/components/ui/select/SelectFieldTrigger.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

import { TEXT_LENGTH_UNITS, useTextLength } from './useTextLength'

type LengthKey = 'textDecorationThickness' | 'textUnderlineOffset'
/** The fields the settings preview while they are dragged or typed, and then commit. */
type DecorationKey = LengthKey | 'textDecorationFills'

/**
 * The settings of the decoration every selected text shares, as Figma's underline details hold
 * them: an underline's style, thickness, offset, and ink skipping, and either decoration's colour.
 */
const { node, nodes, decoration, decorationStyle, skipInk, fills } = defineProps<{
  /** The first selected text, as the panel shows it, which automatic values are measured on. */
  node: SceneNode
  /** Every selected text; a length reads Mixed when theirs differ. */
  nodes: readonly SceneNode[]
  decoration: TextDecoration
  decorationStyle: TextDecorationStyle | ''
  skipInk: boolean | ''
  /** The decoration's own paints, empty when it takes the text's fill. */
  fills: Fill[] | null
}>()
const emit = defineEmits<{
  style: [value: TextDecorationStyle]
  skipInk: [value: boolean]
  /** A change shown while it is made, which `commit` records as one undo step. */
  update: [key: DecorationKey, value: TextLength | null | Fill[]]
  commit: [key: DecorationKey]
  cancel: [key: DecorationKey]
}>()

const panels = useMessages('panels')
const typography = useMessages('panels/typography')
const thicknessPopup = useRetainedPopup()
const offsetPopup = useRetainedPopup()

const underline = computed(() => decoration === 'UNDERLINE')
const styleOptions = computed(() => [
  { value: 'SOLID', label: typography.value.decorationSolid },
  { value: 'DOTTED', label: typography.value.decorationDotted },
  { value: 'WAVY', label: typography.value.decorationWavy }
])

/** Rounded as the fields show lengths, so a fixed value starts where the automatic one was. */
function rounded(value: number): number {
  return Math.round(value * 100) / 100
}

/** One of the underline's lengths across the selection, in the unit the texts share. */
function useDecorationLength(key: LengthKey, metric: 'thickness' | 'offset') {
  const automatic = (text: SceneNode) => rounded(automaticUnderline(text)[metric])
  const { value, suffix, length } = useTextLength(() => nodes, key, automatic)
  /** Whether the length is automatic or fixed, or neither where the selected texts differ. */
  const mode = computed(() => {
    if (nodes.every((text) => text[key] === null)) return 'AUTO'
    return nodes.some((text) => text[key] === null) ? undefined : 'FIXED'
  })
  return {
    value,
    suffix,
    mode,
    update: (next: number, unit?: string) => emit('update', key, length(next, unit)),
    /** The panel commits what it previewed, so a typed unit is previewed first. */
    commit(next: number, unit?: string) {
      if (unit) emit('update', key, length(next, unit))
      emit('commit', key)
    },
    setMode: (next: string) => change(key, next === 'AUTO' ? null : pixelLength(automatic(node)))
  }
}
const thickness = useDecorationLength('textDecorationThickness', 'thickness')
const offset = useDecorationLength('textUnderlineOffset', 'offset')

const lengths = computed(() => [
  {
    key: 'textDecorationThickness' as const,
    label: typography.value.decorationThickness,
    modeLabel: typography.value.decorationThicknessMode,
    field: thickness,
    value: thickness.value.value,
    suffix: thickness.suffix.value,
    mode: thickness.mode.value,
    popup: thicknessPopup
  },
  {
    key: 'textUnderlineOffset' as const,
    label: typography.value.decorationOffset,
    modeLabel: typography.value.decorationOffsetMode,
    field: offset,
    value: offset.value.value,
    suffix: offset.suffix.value,
    mode: offset.mode.value,
    popup: offsetPopup
  }
])
const color = computed(() => fills?.find((fill) => fill.visible && fill.type === 'SOLID'))
/** The text's own colour, which a decoration given a colour of its own starts from. */
const textColor = computed<Color>(() => {
  const fill = node.fills.find((paint) => paint.visible && paint.type === 'SOLID')
  return fill ? { ...fill.color, a: fill.opacity } : BLACK
})

/** A change made at once, as one undo step. */
function change(key: DecorationKey, value: TextLength | null | Fill[]) {
  emit('update', key, value)
  emit('commit', key)
}

function solid(next: Color): Fill {
  const base = color.value
  return base
    ? { ...base, color: { ...next, a: 1 }, opacity: next.a }
    : { type: 'SOLID', color: { ...next, a: 1 }, opacity: next.a, visible: true }
}
</script>

<template>
  <div class="mb-3 grid gap-1.5" data-property="decoration-settings">
    <template v-if="underline">
      <PanelFieldGroup :label="typography.decorationStyle">
        <AppSelect
          :label="typography.decorationStyle"
          :model-value="decorationStyle"
          :placeholder="panels.mixed"
          :options="styleOptions"
          data-property="decoration-style"
          @update:model-value="emit('style', $event as TextDecorationStyle)"
        />
      </PanelFieldGroup>

      <PanelGrid :columns="2">
        <PanelFieldGroup v-for="length in lengths" :key="length.key" :label="length.label">
          <NumberField
            :model-value="length.value"
            :placeholder="panels.mixed"
            :aria-label="length.label"
            :min="length.key === 'textDecorationThickness' ? 0 : -1000"
            :step="0.5"
            :suffix="length.suffix"
            :units="TEXT_LENGTH_UNITS"
            :data-property="length.key"
            @update:model-value="length.field.update"
            @commit="(value, _previous, unit) => length.field.commit(value, unit)"
            @cancel="emit('cancel', length.key)"
          >
            <template v-if="length.mode === 'AUTO'" #display
              ><span class="min-w-0 flex-1 truncate text-surface">{{ panels.auto }}</span></template
            >
            <template #suffix>
              <AppSelectRoot
                v-model:open="length.popup.open.value"
                :model-value="length.mode"
                @update:model-value="length.field.setMode(String($event))"
              >
                <SelectFieldTrigger :label="length.modeLabel" />
                <AppSelectContent v-if="length.popup.portalActive.value" align="end">
                  <AppSelectItem value="AUTO">{{ panels.auto }}</AppSelectItem>
                  <AppSelectItem value="FIXED">{{ panels.sizingFixed }}</AppSelectItem>
                </AppSelectContent>
              </AppSelectRoot>
            </template>
          </NumberField>
        </PanelFieldGroup>
      </PanelGrid>

      <label class="flex items-center justify-between gap-1.5 text-2xs text-muted">
        <span>{{ typography.skipInk }}</span>
        <AppSwitch
          :model-value="skipInk === true"
          :label="typography.skipInk"
          data-property="decoration-skip-ink"
          @update:model-value="emit('skipInk', $event)"
        />
      </label>
    </template>

    <PanelFieldGroup :label="typography.decorationColor" :ui="{ container: 'flex-row gap-1.5' }">
      <PaintField v-if="color" class="min-w-0 flex-1" data-property="decoration-color">
        <template #preview>
          <ColorPicker
            :color="{ ...color.color, a: color.opacity }"
            @update="emit('update', 'textDecorationFills', [solid($event)])"
            @commit="emit('commit', 'textDecorationFills')"
            @cancel="emit('cancel', 'textDecorationFills')"
          />
        </template>
        <template #value>
          <PaintValue
            :color="color.color"
            :label="typography.decorationColor"
            @update="change('textDecorationFills', [solid({ ...$event, a: color.opacity })])"
          />
        </template>
      </PaintField>
      <span
        v-else
        :class="[
          panelFieldBase,
          'flex min-w-0 flex-1 items-center truncate px-2 text-2xs text-muted'
        ]"
        >{{ typography.decorationTextColor }}</span
      >
      <IconButton
        v-if="color"
        :label="typography.removeDecorationColor"
        @click="change('textDecorationFills', [])"
      >
        <icon-lucide-minus class="size-3.5" />
      </IconButton>
      <IconButton
        v-else
        :label="typography.addDecorationColor"
        @click="change('textDecorationFills', [solid(textColor)])"
      >
        <icon-lucide-plus class="size-3.5" />
      </IconButton>
    </PanelFieldGroup>
  </div>
</template>
