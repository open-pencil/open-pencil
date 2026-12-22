<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'

import {
  loadShaderCatalog,
  shaderEffectLabel,
  type ShaderDefinition
} from '@open-pencil/core/shaders'
import type { Effect, SceneNode } from '@open-pencil/scene-graph'
import { shaderOfEffect, type ShaderPreset } from '@open-pencil/scene-graph/shaders'
import { canDrawShaders } from '@open-pencil/vue/canvas/surface'
import {
  parseShaderPreset,
  setShaderEffectProp,
  setShaderEffectType,
  shaderPresetJSON
} from '@open-pencil/vue/controls/shader'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { useShaderEditing } from '@/components/fill-picker/shader/shader-edit'
import ShaderEffectControls from '@/components/fill-picker/shader/ShaderEffectControls.vue'
import ShaderEffectThumb from '@/components/fill-picker/shader/ShaderEffectThumb.vue'
import ShaderFillPicker from '@/components/fill-picker/shader/ShaderFillPicker.vue'
import PropertyItemRow from '@/components/properties/item-list/PropertyItemRow.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppFormField from '@/components/ui/input/AppFormField.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { useFillSwatchTriggerUI } from '@/components/ui/paint/swatch-trigger'
import AppCombobox from '@/components/ui/select/AppCombobox.vue'

/**
 * A layer's Shader effects, listed apart from its other effects as Figma lists them: one row each,
 * named by its shader, which the layer draws through in turn, each taking in what the one before
 * drew. A row opens its shader's settings; the heading edits them all as one preset's JSON, which
 * also takes a preset copied from shaders.com, each of its shaders becoming an effect of its own.
 */
const { effects, node, nodeIds, expanded } = defineProps<{
  effects: readonly Effect[]
  /** The layer whose effects these are, which holds their shaders' presets. */
  node: SceneNode | null
  nodeIds: string[]
  /** The effect whose settings are open, of all the layer's effects. */
  expanded: number | null
}>()
const emit = defineEmits<{ toggle: [index: number]; remove: [index: number] }>()

const store = useEditorStore()
const panels = useMessages('panels')
const common = useMessages('common')
const { styles: previewButton } = useFillSwatchTriggerUI({
  variants: { size: 'md', framed: true }
})

const catalog = shallowRef<ShaderDefinition[]>([])
onMounted(async () => {
  catalog.value = await loadShaderCatalog()
})
const definitions = computed(() => new Map(catalog.value.map((item) => [item.name, item])))
// A Shader effect changes the layer beneath it, so it offers only the shaders that do.
const shaderOptions = computed(() =>
  catalog.value
    .filter((item) => item.filter)
    .map((item) => ({
      value: item.name,
      label: shaderEffectLabel(item.name),
      group: item.category,
      description: item.description
    }))
)

/** Each Shader effect with its place among all the layer's effects and its preset, if ours. */
const rows = computed(() =>
  effects.flatMap((effect, index) => {
    if (effect.type !== 'SHADER') return []
    const preset = node ? (shaderOfEffect(node, effect)?.preset ?? null) : null
    const component = preset?.components.length === 1 ? preset.components[0] : undefined
    const definition = component && definitions.value.get(component.type)
    return [{ effect, index, preset, component, definition }]
  })
)
const ours = computed(() => rows.value.flatMap((row) => (row.preset ? [row.preset] : [])))

// The canvas shows handles of the one shader whose settings are open.
const open = computed(() => rows.value.find((row) => row.index === expanded && row.component))
useShaderEditing(
  () => (open.value ? { list: 'effects', index: open.value.index } : null),
  computed(() => (open.value ? 0 : null))
)

function setShader(index: number, preset: ShaderPreset) {
  store.setShaderEffect(nodeIds, index, preset)
}

/** Changing a row's shader starts it from the new shader's own defaults. */
function setType(index: number, preset: ShaderPreset, type: string) {
  if (preset.components[0]?.type === type) return
  setShader(index, setShaderEffectType(preset, 0, type))
}

const editingJSON = ref(false)
const json = ref('')
const invalid = ref(false)
// A draft is the selected layers' preset: another selection closes it unapplied.
watch(
  () => nodeIds.join(','),
  () => {
    editingJSON.value = false
  }
)
function toggleJSON() {
  editingJSON.value = !editingJSON.value
  json.value = shaderPresetJSON({ components: ours.value.flatMap((item) => item.components) })
  invalid.value = false
}
function applyJSON() {
  const parsed = parseShaderPreset(json.value)
  invalid.value = parsed === null
  if (!parsed) return
  store.setShaderEffects(
    nodeIds,
    parsed.components.map((component) => ({ components: [component] }))
  )
  editingJSON.value = false
}
</script>

<template>
  <div class="mt-1 flex flex-col" data-test-id="shader-effect-rows">
    <div class="flex h-7 items-center gap-2">
      <span class="text-2xs text-muted">{{ panels.shaderEffects }}</span>
      <div class="h-px flex-1 bg-border" />
      <IconButton
        :label="panels.shaderPreset"
        :data-active="editingJSON || undefined"
        data-test-id="shader-preset-toggle"
        @click="toggleJSON"
      >
        <icon-lucide-braces class="size-3" />
      </IconButton>
    </div>

    <AppAlert
      v-if="!canDrawShaders()"
      tone="warning"
      :heading="panels.shaderNeedsWebGPU"
      class="mb-1.5"
      data-test-id="shader-no-webgpu"
    />

    <div v-if="editingJSON" class="flex flex-col gap-1.5 pb-2">
      <AppFormField
        :label="panels.shaderPreset"
        label-hidden
        :error="invalid ? panels.invalidShaderPreset : null"
      >
        <template #default="{ id, invalid: fieldInvalid, describedBy }">
          <AppTextarea
            :id="id"
            v-model="json"
            :rows="8"
            :aria-invalid="fieldInvalid || undefined"
            :aria-describedby="describedBy"
            class="font-mono text-2xs"
          />
        </template>
      </AppFormField>
      <div class="flex justify-end gap-1.5">
        <AppButton variant="ghost" size="sm" @click="editingJSON = false">
          {{ common.cancel }}
        </AppButton>
        <AppButton size="sm" data-test-id="shader-preset-apply" @click="applyJSON">
          {{ panels.applyShaderPreset }}
        </AppButton>
      </div>
    </div>

    <div
      v-for="row in rows"
      :key="`${row.index}:${row.effect.visible ? 'visible' : 'hidden'}`"
      :data-effect-index="row.index"
      :data-shader-effect="row.component?.type"
      data-effect-group
    >
      <PropertyItemRow
        prop-key="effects"
        :index="row.index"
        :visibility-label="panels.toggleVisibility"
        :remove-label="panels.removeEffect"
        @remove="emit('remove', row.index)"
      >
        <div class="flex min-w-0 flex-1 items-center gap-1.5">
          <Tip
            :label="
              expanded === row.index ? panels.collapseEffectSettings : panels.expandEffectSettings
            "
          >
            <button
              type="button"
              :aria-expanded="expanded === row.index"
              :aria-label="
                expanded === row.index ? panels.collapseEffectSettings : panels.expandEffectSettings
              "
              data-property="effect-expand"
              :class="previewButton.root"
              @click="emit('toggle', row.index)"
            >
              <icon-lucide-sparkles class="size-3 text-muted" />
            </button>
          </Tip>
          <div class="min-w-0 flex-1">
            <AppCombobox
              v-if="row.preset && row.component"
              :model-value="row.component.type"
              :options="shaderOptions"
              :label="panels.shader"
              :search-placeholder="panels.searchShaderEffects"
              :empty-label="panels.noShaderEffects"
              :result-limit="catalog.length"
              :ui="{ content: 'w-64' }"
              data-property="effect-shader"
              @update:model-value="row.preset && setType(row.index, row.preset, $event)"
            >
              <template #option="{ option }">
                <ShaderEffectThumb :effect="definitions.get(option.value)" />
                <span class="min-w-0 flex-1 truncate text-surface">{{ option.label }}</span>
              </template>
            </AppCombobox>
            <span v-else class="block truncate px-2 text-xs text-surface">{{ panels.shader }}</span>
          </div>
        </div>
      </PropertyItemRow>

      <div v-if="expanded === row.index" class="py-2" data-slot="effect-settings">
        <ShaderEffectControls
          v-if="row.preset && row.component && row.definition"
          :effect="row.definition"
          :component="row.component"
          @set="
            (key, value) =>
              row.preset && setShader(row.index, setShaderEffectProp(row.preset, 0, key, value))
          "
        />
        <!-- A preset of several shaders, as a script or an older file gave it, keeps its list. -->
        <ShaderFillPicker
          v-else-if="row.preset && !row.component"
          :preset="row.preset"
          filters
          :target="{ list: 'effects', index: row.index }"
          @update="setShader(row.index, $event)"
        />
        <p
          v-else-if="!row.preset"
          class="px-3 text-xs text-muted"
          data-property="effect-figma-shader"
        >
          {{ panels.figmaShaderEffect }}
        </p>
      </div>
    </div>
  </div>
</template>
