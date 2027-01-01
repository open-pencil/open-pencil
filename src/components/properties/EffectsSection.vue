<script setup lang="ts">
import { computed, ref } from 'vue'

import type { Effect, Fill, GlassEffectParams, SceneNode } from '@open-pencil/scene-graph'
import { colorToHexRaw } from '@open-pencil/scene-graph/color'
import { UNSET_GLASS } from '@open-pencil/scene-graph/constants'
import type { Color } from '@open-pencil/scene-graph/primitives'
import type { EffectBindingProperty } from '@open-pencil/scene-graph/variables'
import {
  useColorBindingProvider,
  type BindingTarget
} from '@open-pencil/vue/controls/binding-provider'
import { useDepthControls } from '@open-pencil/vue/controls/depth'
import {
  type BlurKind,
  type EffectChange,
  useEffectsControls
} from '@open-pencil/vue/controls/effects'
import { DEFAULT_SHADER_FILTER_PRESET } from '@open-pencil/vue/controls/shader'
import { useMessages } from '@open-pencil/vue/i18n'
import {
  BindableValueRoot,
  type BindableValueActions
} from '@open-pencil/vue/primitives/BindableValue'

import { useEditorStore } from '@/app/editor/active-store'
import { useBlurRampEditing } from '@/app/editor/paint-edits/blur-ramp'
import ColorPicker from '@/components/ColorPicker/ColorPicker.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import PaintField from '@/components/inputs/PaintField.vue'
import VariableBindingPicker from '@/components/properties/binding/VariableBindingPicker.vue'
import {
  commitDiscretePropertyListChange,
  useBlendModeGroups
} from '@/components/properties/blend-mode/use'
import type { DepthEffect } from '@/components/properties/effects/depth'
import DepthAddMenu from '@/components/properties/effects/DepthAddMenu.vue'
import DepthEffectRows from '@/components/properties/effects/DepthEffectRows.vue'
import NoiseSettings from '@/components/properties/effects/NoiseSettings.vue'
import ShaderEffectRows from '@/components/properties/effects/ShaderEffectRows.vue'
import TextureSettings from '@/components/properties/effects/TextureSettings.vue'
import PropertyItemRow from '@/components/properties/item-list/PropertyItemRow.vue'
import {
  applyPaintMutation,
  cancelPaintMutation,
  commitPaintMutation
} from '@/components/properties/paint/binding'
import PaintValue from '@/components/properties/paint/PaintValue.vue'
import PropertyListRoot from '@/components/properties/PropertyListRoot.vue'
import { useSharedStylePicker } from '@/components/properties/shared-style/useSharedStylePicker'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import { fillSwatchTrigger } from '@/components/ui/paint/swatch-trigger'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'

const store = useEditorStore()
const effectsCtx = useEffectsControls()
const depth = useDepthControls()
const expandedDepth = ref<DepthEffect | null>(null)
const panels = useMessages('panels')
const common = useMessages('common')
// An effect's preview toggles its settings; it is a swatch for shadows and an icon otherwise.
const effectPreviewButton = fillSwatchTrigger({ size: 'md', framed: true }).root()
useBlurRampEditing(effectsCtx.expandedIndex)

const blurKindOptions = computed(() => [
  { value: 'UNIFORM', label: panels.value.uniformBlur },
  { value: 'PROGRESSIVE', label: panels.value.progressiveBlur }
])
const colorProvider = useColorBindingProvider()
const blendModeGroups = useBlendModeGroups()
const {
  visible: stylesVisible,
  hasStyle,
  value: styleValue,
  groups: styleGroups,
  update: updateStyle
} = useSharedStylePicker('effect')

/**
 * Switches effect `index` to `type`. A Shader effect starts from a filter that shows on any
 * content, set with its preset in one step, and moves to the layer's Shader effects; the other
 * types change only the effect.
 */
function setEffectType(
  patch: (index: number, changes: Partial<Effect>) => void,
  node: SceneNode | null,
  nodeIds: string[],
  index: number,
  type: Effect['type']
) {
  if (type === 'SHADER') {
    store.setShaderEffect(nodeIds, index, DEFAULT_SHADER_FILTER_PRESET)
    return
  }
  effectsCtx.updateType(patch, node, index, type)
}

/** The binding field of one effect property on every selected layer, such as `effects/0/radius`. */
function effectTargets(
  nodeIds: readonly string[],
  index: number,
  property: EffectBindingProperty
): BindingTarget[] {
  return nodeIds.map((nodeId) => ({ nodeId, path: `effects/${index}/${property}` }))
}

/**
 * Changes the effect's colour, detaching a bound one on its first change. The picker's `commit`
 * ends the step, so a drag is one.
 */
function updateEffectColor(
  binding: BindableValueActions<Color>,
  flush: () => void,
  update: () => void
) {
  applyPaintMutation(binding, flush, update)
}

/** A typed colour is a step of its own. */
function setEffectColor(
  binding: BindableValueActions<Color>,
  flush: () => void,
  update: () => void
) {
  if (applyPaintMutation(binding, flush, update)) commitPaintMutation(binding)
}

function onEffectPickerOpenChange(open: boolean, binding: BindableValueActions<Color>) {
  if (!open) commitPaintMutation(binding)
}

/** One glass value changed on each selected layer, the rest of each layer's kept. */
function glassChange<K extends keyof GlassEffectParams>(
  key: K,
  value: GlassEffectParams[K]
): EffectChange {
  return (effect) => ({ glass: { ...(effect.glass ?? UNSET_GLASS), [key]: value } })
}

/**
 * Each selected progressive blur starting at `radius`, its own ramp otherwise kept; Figma keeps a
 * start over 100 at 100.
 */
function startRadiusChange(radius: number): EffectChange {
  const startRadius = Math.min(Math.max(radius, 0), 100)
  return (effect) =>
    effect.progressive ? { progressive: { ...effect.progressive, startRadius } } : {}
}

/** A percentage field's value as Figma's 0–1 glass amount. */
function fraction(percent: number): number {
  return Math.max(0, Math.min(1, percent / 100))
}

function effectPreview(effect: Effect): Fill {
  return {
    type: 'SOLID',
    color: effect.color,
    opacity: 1,
    visible: effect.visible
  }
}
</script>

<template>
  <PropertyListRoot
    v-slot="{ items, isMixed, activeNode, selectedNodeIds, flush, actions }"
    prop-key="effects"
    :label="panels.effects"
  >
    <PanelSection
      :label="panels.effects"
      :empty="
        !isMixed && items.length === 0 && !depth.hasTransform.value && !depth.hasPerspective.value
      "
    >
      <template #actions>
        <AppSelect
          v-if="stylesVisible && !hasStyle"
          :model-value="styleValue"
          :groups="styleGroups"
          @update:model-value="updateStyle"
        >
          <template #trigger
            ><IconButton :label="panels.effectStyle" data-property="effect-style"
              ><icon-lucide-layout-grid class="size-3.5" /></IconButton
          ></template>
        </AppSelect>
        <DepthAddMenu v-if="depth.canTurn.value" :depth="depth" @added="expandedDepth = $event" />
        <IconButton
          :label="panels.addEffect"
          @click="actions.add(effectsCtx.createDefaultEffect())"
        >
          <icon-lucide-plus class="size-3.5" />
        </IconButton>
      </template>

      <AppSelect
        v-if="stylesVisible && hasStyle"
        :model-value="styleValue"
        :groups="styleGroups"
        :label="panels.effectStyle"
        data-property="effect-style"
        class="mb-1.5"
        @update:model-value="updateStyle"
      />

      <p v-if="isMixed" class="text-2xs text-muted">{{ panels.mixedEffectsHelp }}</p>

      <!-- Shader effects are listed after the others, as Figma lists them. -->
      <template
        v-for="(effect, index) in items"
        :key="`${index}:${effect.visible ? 'visible' : 'hidden'}`"
      >
        <div v-if="effect.type !== 'SHADER'" :data-effect-index="index" data-effect-group>
          <PropertyItemRow
            prop-key="effects"
            :index="index"
            :visibility-label="panels.toggleVisibility"
            :remove-label="panels.removeEffect"
            class="items-start"
            @remove="effectsCtx.adjustExpandedAfterRemove(index)"
          >
            <div class="flex min-w-0 flex-1 flex-col">
              <div class="flex min-w-0 items-center gap-1.5">
                <Tip
                  :label="
                    effectsCtx.expandedIndex.value === index
                      ? panels.collapseEffectSettings
                      : panels.expandEffectSettings
                  "
                >
                  <button
                    type="button"
                    :aria-expanded="effectsCtx.expandedIndex.value === index"
                    :aria-label="
                      effectsCtx.expandedIndex.value === index
                        ? panels.collapseEffectSettings
                        : panels.expandEffectSettings
                    "
                    data-property="effect-expand"
                    :class="effectPreviewButton"
                    @click="effectsCtx.toggleExpand(index)"
                  >
                    <FillSwatch
                      v-if="effectsCtx.isShadow(effect.type)"
                      :fill="effectPreview(effect)"
                      class="size-full border-0"
                    />
                    <icon-lucide-gem
                      v-else-if="effect.type === 'GLASS'"
                      class="size-3 text-muted"
                    />
                    <icon-lucide-square-dashed
                      v-else-if="effect.type === 'NOISE'"
                      class="size-3 text-muted"
                    />
                    <icon-lucide-grip
                      v-else-if="effect.type === 'TEXTURE'"
                      class="size-3 text-muted"
                    />
                    <icon-lucide-layers-2
                      v-else-if="effect.type === 'BACKGROUND_BLUR'"
                      class="size-3 text-muted"
                    />
                    <icon-lucide-droplets v-else class="size-3 text-muted" />
                  </button>
                </Tip>

                <AppSelect
                  class="min-w-0 flex-1"
                  :model-value="effect.type"
                  :options="effectsCtx.effectOptionsFor(items, index)"
                  :label="panels.effects"
                  data-property="effect-type"
                  @update:model-value="
                    setEffectType(
                      actions.patch,
                      activeNode,
                      selectedNodeIds,
                      index,
                      $event as Effect['type']
                    )
                  "
                />
              </div>
            </div>
          </PropertyItemRow>

          <div
            v-if="effectsCtx.expandedIndex.value === index"
            class="flex flex-col gap-1.5 py-2"
            data-slot="effect-settings"
          >
            <PanelFieldGroup v-if="effectsCtx.isShadow(effect.type)" :label="panels.blendMode">
              <AppSelect
                :model-value="effect.blendMode ?? 'NORMAL'"
                :groups="blendModeGroups"
                :label="panels.blendMode"
                data-property="effect-blend-mode"
                @update:model-value="
                  commitDiscretePropertyListChange(flush, () =>
                    actions.patch(index, { blendMode: $event as Effect['blendMode'] })
                  )
                "
              />
            </PanelFieldGroup>
            <template v-if="effectsCtx.isShadow(effect.type)">
              <PanelFieldGroup :label="panels.position">
                <PanelGrid :columns="2">
                  <VariableNumberField
                    icon="X"
                    :aria-label="panels.xAxis"
                    :model-value="effect.offset.x"
                    :node-id="selectedNodeIds[0] ?? ''"
                    :node-ids="selectedNodeIds"
                    :binding-path="`effects/${index}/offsetX`"
                    @update:model-value="
                      effectsCtx.scrubEffect(index, { offset: { ...effect.offset, x: $event } })
                    "
                    @commit="
                      effectsCtx.commitEffect(index, { offset: { ...effect.offset, x: $event } })
                    "
                    @cancel="effectsCtx.cancelEffect"
                  />
                  <VariableNumberField
                    icon="Y"
                    :aria-label="panels.yAxis"
                    :model-value="effect.offset.y"
                    :node-id="selectedNodeIds[0] ?? ''"
                    :node-ids="selectedNodeIds"
                    :binding-path="`effects/${index}/offsetY`"
                    @update:model-value="
                      effectsCtx.scrubEffect(index, { offset: { ...effect.offset, y: $event } })
                    "
                    @commit="
                      effectsCtx.commitEffect(index, { offset: { ...effect.offset, y: $event } })
                    "
                    @cancel="effectsCtx.cancelEffect"
                  />
                </PanelGrid>
              </PanelFieldGroup>

              <PanelGrid :columns="2">
                <PanelFieldGroup :label="panels.blur">
                  <VariableNumberField
                    :aria-label="panels.blur"
                    :model-value="effect.radius"
                    :min="0"
                    :node-id="selectedNodeIds[0] ?? ''"
                    :node-ids="selectedNodeIds"
                    :binding-path="`effects/${index}/radius`"
                    @update:model-value="effectsCtx.scrubEffect(index, { radius: $event })"
                    @commit="effectsCtx.commitEffect(index, { radius: $event })"
                    @cancel="effectsCtx.cancelEffect"
                  >
                    <template #icon><icon-lucide-droplet class="size-3" /></template>
                  </VariableNumberField>
                </PanelFieldGroup>
                <!-- Disabled where the selection would ignore it, with Figma's reason; a layer
                     type that never spreads shows 0, as Figma's field does. -->
                <PanelFieldGroup :label="panels.spread">
                  <Tip
                    :label="effectsCtx.spreadDisabledLabel.value ?? ''"
                    :disabled="effectsCtx.spreadBlocker.value === null"
                  >
                    <VariableNumberField
                      :aria-label="effectsCtx.spreadDisabledLabel.value ?? panels.spread"
                      :model-value="effectsCtx.spreadBlocker.value === 'type' ? 0 : effect.spread"
                      :disabled="effectsCtx.spreadBlocker.value !== null"
                      :bindable="effectsCtx.spreadBlocker.value === null"
                      :node-id="selectedNodeIds[0] ?? ''"
                      :node-ids="selectedNodeIds"
                      :binding-path="`effects/${index}/spread`"
                      @update:model-value="effectsCtx.scrubEffect(index, { spread: $event })"
                      @commit="effectsCtx.commitEffect(index, { spread: $event })"
                      @cancel="effectsCtx.cancelEffect"
                    >
                      <template #icon><icon-lucide-expand class="size-3" /></template>
                    </VariableNumberField>
                  </Tip>
                </PanelFieldGroup>
              </PanelGrid>

              <BindableValueRoot
                v-slot="binding"
                :provider="colorProvider"
                :targets="effectTargets(selectedNodeIds, index, 'color')"
                :value="effect.color"
                batch-label="Change effect color"
              >
                <PanelFieldGroup :label="panels.effectColor">
                  <!-- A bound colour takes its opacity from the variable, as in Figma. -->
                  <PaintField
                    class="w-full flex-none"
                    data-property="effect-color"
                    :opacity="
                      binding.variable || binding.state === 'unresolved'
                        ? undefined
                        : effect.color.a
                    "
                    :opacity-label="panels.opacity"
                    @update:opacity="
                      effectsCtx.updateColor(actions.patch, index, { ...effect.color, a: $event })
                    "
                  >
                    <template #preview>
                      <ColorPicker
                        :color="binding.resolvedValue ?? effect.color"
                        @update="
                          updateEffectColor(binding.actions, flush, () =>
                            effectsCtx.updateColor(actions.patch, index, $event)
                          )
                        "
                        @commit="commitPaintMutation(binding.actions)"
                        @cancel="cancelPaintMutation(binding.actions)"
                        @open-change="onEffectPickerOpenChange($event, binding.actions)"
                      />
                    </template>
                    <template #value>
                      <PaintValue
                        :color="effect.color"
                        :resolved-color="binding.resolvedValue"
                        :variable-name="binding.variable?.name ?? binding.bindingId"
                        :unavailable-label="
                          binding.state === 'unresolved' ? panels.unresolvedVariable : undefined
                        "
                        :label="panels.effectColor"
                        @update="
                          setEffectColor(binding.actions, flush, () =>
                            effectsCtx.updateColor(actions.patch, index, $event)
                          )
                        "
                      />
                    </template>
                    <template #binding>
                      <VariableBindingPicker
                        :trigger-label="panels.applyVariable"
                        :search-placeholder="common.search"
                        :empty-label="panels.noVariablesFound"
                        :detach-label="panels.detachVariable"
                        :create-label="
                          panels.createColorVariable({ value: `#${colorToHexRaw(effect.color)}` })
                        "
                        :create-name-placeholder="panels.variableName"
                        :create-submit-label="panels.create"
                      />
                    </template>
                  </PaintField>
                </PanelFieldGroup>
              </BindableValueRoot>

              <label
                v-if="effect.type === 'DROP_SHADOW'"
                class="flex cursor-pointer items-center gap-2 text-xs text-surface"
              >
                <AppCheckbox
                  :model-value="effect.showShadowBehindNode !== false"
                  :ariaLabel="panels.showShadowBehind"
                  data-property="effect-show-behind"
                  @update:model-value="
                    effectsCtx.commitEffect(index, { showShadowBehindNode: $event })
                  "
                />
                {{ panels.showShadowBehind }}
              </label>
            </template>

            <template v-else-if="effect.type === 'GLASS'">
              <PanelGrid :columns="2">
                <PanelFieldGroup :label="panels.glassLightAngle">
                  <NumberField
                    suffix="°"
                    :inherit-binding="false"
                    :aria-label="panels.glassLightAngle"
                    :model-value="(effect.glass ?? UNSET_GLASS).lightAngle"
                    data-property="glass-light-angle"
                    @update:model-value="
                      effectsCtx.scrubEffect(index, glassChange('lightAngle', $event))
                    "
                    @commit="effectsCtx.commitEffect(index, glassChange('lightAngle', $event))"
                    @cancel="effectsCtx.cancelEffect"
                  >
                    <template #icon><icon-lucide-rotate-cw class="size-3" /></template>
                  </NumberField>
                </PanelFieldGroup>
                <PanelFieldGroup :label="panels.glassLightIntensity">
                  <NumberField
                    suffix="%"
                    :inherit-binding="false"
                    :aria-label="panels.glassLightIntensity"
                    :model-value="Math.round((effect.glass ?? UNSET_GLASS).lightIntensity * 100)"
                    :min="0"
                    :max="100"
                    data-property="glass-light-intensity"
                    @update:model-value="
                      effectsCtx.scrubEffect(index, glassChange('lightIntensity', fraction($event)))
                    "
                    @commit="
                      effectsCtx.commitEffect(
                        index,
                        glassChange('lightIntensity', fraction($event))
                      )
                    "
                    @cancel="effectsCtx.cancelEffect"
                  >
                    <template #icon><icon-lucide-sun class="size-3" /></template>
                  </NumberField>
                </PanelFieldGroup>
              </PanelGrid>
              <PanelGrid :columns="2">
                <PanelFieldGroup :label="panels.glassRefraction">
                  <NumberField
                    suffix="%"
                    :inherit-binding="false"
                    :aria-label="panels.glassRefraction"
                    :model-value="Math.round((effect.glass ?? UNSET_GLASS).refraction * 100)"
                    :min="0"
                    :max="100"
                    data-property="glass-refraction"
                    @update:model-value="
                      effectsCtx.scrubEffect(index, glassChange('refraction', fraction($event)))
                    "
                    @commit="
                      effectsCtx.commitEffect(index, glassChange('refraction', fraction($event)))
                    "
                    @cancel="effectsCtx.cancelEffect"
                  >
                    <template #icon><icon-lucide-waves class="size-3" /></template>
                  </NumberField>
                </PanelFieldGroup>
                <PanelFieldGroup :label="panels.glassDepth">
                  <NumberField
                    :inherit-binding="false"
                    :aria-label="panels.glassDepth"
                    :model-value="(effect.glass ?? UNSET_GLASS).depth"
                    :min="1"
                    :max="100"
                    data-property="glass-depth"
                    @update:model-value="
                      effectsCtx.scrubEffect(index, glassChange('depth', $event))
                    "
                    @commit="effectsCtx.commitEffect(index, glassChange('depth', $event))"
                    @cancel="effectsCtx.cancelEffect"
                  >
                    <template #icon><icon-lucide-arrow-down-to-line class="size-3" /></template>
                  </NumberField>
                </PanelFieldGroup>
              </PanelGrid>
              <PanelGrid :columns="2">
                <PanelFieldGroup :label="panels.glassDispersion">
                  <NumberField
                    suffix="%"
                    :inherit-binding="false"
                    :aria-label="panels.glassDispersion"
                    :model-value="Math.round((effect.glass ?? UNSET_GLASS).dispersion * 100)"
                    :min="0"
                    :max="100"
                    data-property="glass-dispersion"
                    @update:model-value="
                      effectsCtx.scrubEffect(index, glassChange('dispersion', fraction($event)))
                    "
                    @commit="
                      effectsCtx.commitEffect(index, glassChange('dispersion', fraction($event)))
                    "
                    @cancel="effectsCtx.cancelEffect"
                  >
                    <template #icon><icon-lucide-rainbow class="size-3" /></template>
                  </NumberField>
                </PanelFieldGroup>
                <PanelFieldGroup :label="panels.glassFrost">
                  <VariableNumberField
                    :aria-label="panels.glassFrost"
                    :model-value="effect.radius"
                    :min="0"
                    :node-id="selectedNodeIds[0] ?? ''"
                    :node-ids="selectedNodeIds"
                    :binding-path="`effects/${index}/radius`"
                    data-property="glass-frost"
                    @update:model-value="effectsCtx.scrubEffect(index, { radius: $event })"
                    @commit="effectsCtx.commitEffect(index, { radius: $event })"
                    @cancel="effectsCtx.cancelEffect"
                  >
                    <template #icon><icon-lucide-snowflake class="size-3" /></template>
                  </VariableNumberField>
                </PanelFieldGroup>
              </PanelGrid>
            </template>

            <NoiseSettings
              v-else-if="effect.type === 'NOISE'"
              :effect="effect"
              @scrub="effectsCtx.scrubEffect(index, $event)"
              @commit="effectsCtx.commitEffect(index, $event)"
              @cancel="effectsCtx.cancelEffect"
              @patch="actions.patch(index, $event)"
            />

            <TextureSettings
              v-else-if="effect.type === 'TEXTURE'"
              :effect="effect"
              :index="index"
              :node-ids="selectedNodeIds"
              @scrub="effectsCtx.scrubEffect(index, $event)"
              @commit="effectsCtx.commitEffect(index, $event)"
              @cancel="effectsCtx.cancelEffect"
            />

            <template v-else>
              <SegmentedControl
                :model-value="effect.progressive ? 'PROGRESSIVE' : 'UNIFORM'"
                :options="blurKindOptions"
                :label="panels.blurType"
                data-property="effect-blur-type"
                @change="
                  effectsCtx.commitEffect(index, effectsCtx.blurKindChange($event as BlurKind))
                "
              />
              <PanelGrid :columns="2">
                <PanelFieldGroup v-if="effect.progressive" :label="panels.blurStart">
                  <NumberField
                    :inherit-binding="false"
                    :aria-label="panels.blurStart"
                    :model-value="effect.progressive.startRadius"
                    :min="0"
                    :max="100"
                    data-property="effect-blur-start"
                    @update:model-value="effectsCtx.scrubEffect(index, startRadiusChange($event))"
                    @commit="effectsCtx.commitEffect(index, startRadiusChange($event))"
                    @cancel="effectsCtx.cancelEffect"
                  >
                    <template #icon><icon-lucide-droplet class="size-3" /></template>
                  </NumberField>
                </PanelFieldGroup>
                <PanelFieldGroup :label="effect.progressive ? panels.blurEnd : panels.blur">
                  <VariableNumberField
                    :aria-label="effect.progressive ? panels.blurEnd : panels.blur"
                    :model-value="effect.radius"
                    :min="0"
                    :node-id="selectedNodeIds[0] ?? ''"
                    :node-ids="selectedNodeIds"
                    :binding-path="`effects/${index}/radius`"
                    @update:model-value="effectsCtx.scrubEffect(index, { radius: $event })"
                    @commit="effectsCtx.commitEffect(index, { radius: $event })"
                    @cancel="effectsCtx.cancelEffect"
                  >
                    <template #icon><icon-lucide-droplet class="size-3" /></template>
                  </VariableNumberField>
                </PanelFieldGroup>
              </PanelGrid>
            </template>
          </div>
        </div>
      </template>

      <ShaderEffectRows
        v-if="!isMixed && items.some((effect) => effect.type === 'SHADER')"
        :effects="items"
        :node="activeNode"
        :node-ids="selectedNodeIds"
        :expanded="effectsCtx.expandedIndex.value"
        @toggle="effectsCtx.toggleExpand($event)"
        @remove="effectsCtx.adjustExpandedAfterRemove($event)"
      />
      <DepthEffectRows v-model:expanded="expandedDepth" :depth="depth" />
    </PanelSection>
  </PropertyListRoot>
</template>
