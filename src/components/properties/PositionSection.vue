<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue'

import { MAX_SKEW } from '@open-pencil/scene-graph/layout'
import { useEditorCommands } from '@open-pencil/vue/editor/commands'
import { useMessages } from '@open-pencil/vue/i18n'
import { PositionControlsRoot } from '@open-pencil/vue/primitives/PositionControls'

import { useEditorStore } from '@/app/editor/active-store'
import { IconSkew } from '@/components/icons/skew'
import NumberField from '@/components/inputs/NumberField.vue'
import AlignmentActionsMenu from '@/components/properties/AlignmentActionsMenu.vue'
import IsometricMenu from '@/components/properties/IsometricMenu.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

const panels = useMessages('panels')
const store = useEditorStore()
const { getCommand } = useEditorCommands()
const canTidy = getCommand('selection.tidyUp').enabled

const skewRow = useTemplateRef('skewRow')

/** Shows the Skew field and puts the caret in it, as a press on the field would. */
async function showSkewField(show: () => void) {
  show()
  await nextTick()
  skewRow.value?.querySelector<HTMLElement>('[data-property="skew"]')?.focus()
}

function handleAlign(
  nodeAlign: (axis: 'horizontal' | 'vertical', pos: 'min' | 'center' | 'max') => void,
  axis: 'horizontal' | 'vertical',
  pos: 'min' | 'center' | 'max'
) {
  const editState = store.state.nodeEditState
  if (editState && editState.selectedVertexIndices.size >= 2) {
    store.nodeEditAlignVertices(axis, pos)
  } else {
    nodeAlign(axis, pos)
  }
}
</script>

<template>
  <PositionControlsRoot
    v-slot="{
      active,
      xValue,
      yValue,
      rotationValue,
      skewValue,
      skews,
      skewed,
      skewShown,
      isometricFace,
      rotates,
      inAutoLayout,
      ignoresAutoLayout,
      actions
    }"
  >
    <PanelSection v-if="active" :label="panels.position">
      <template v-if="inAutoLayout" #actions>
        <IconButton
          :label="panels.ignoreAutoLayout"
          :active="ignoresAutoLayout"
          @click="actions.toggleIgnoreAutoLayout"
        >
          <icon-lucide-scan class="size-3.5" />
        </IconButton>
      </template>
      <div
        role="toolbar"
        dir="ltr"
        :aria-label="panels.position"
        class="mb-1.5 flex justify-between"
      >
        <div class="flex gap-0.5">
          <IconButton
            :label="panels.alignLeft"
            size="xs"
            @click="handleAlign(actions.align, 'horizontal', 'min')"
          >
            <icon-lucide-align-start-vertical class="size-3.5" />
          </IconButton>
          <IconButton
            :label="panels.alignCenterHorizontally"
            size="xs"
            @click="handleAlign(actions.align, 'horizontal', 'center')"
          >
            <icon-lucide-align-center-vertical class="size-3.5" />
          </IconButton>
          <IconButton
            :label="panels.alignRight"
            size="xs"
            @click="handleAlign(actions.align, 'horizontal', 'max')"
          >
            <icon-lucide-align-end-vertical class="size-3.5" />
          </IconButton>
        </div>
        <div class="flex gap-0.5">
          <IconButton
            :label="panels.alignTop"
            size="xs"
            @click="handleAlign(actions.align, 'vertical', 'min')"
          >
            <icon-lucide-align-start-horizontal class="size-3.5" />
          </IconButton>
          <IconButton
            :label="panels.alignCenterVertically"
            size="xs"
            @click="handleAlign(actions.align, 'vertical', 'center')"
          >
            <icon-lucide-align-center-horizontal class="size-3.5" />
          </IconButton>
          <IconButton
            :label="panels.alignBottom"
            size="xs"
            @click="handleAlign(actions.align, 'vertical', 'max')"
          >
            <icon-lucide-align-end-horizontal class="size-3.5" />
          </IconButton>
          <AlignmentActionsMenu v-if="canTidy" />
        </div>
      </div>

      <PanelGrid :columns="2">
        <Tip :label="panels.xAxis">
          <NumberField
            icon="X"
            data-property="x"
            :aria-label="panels.xAxis"
            :model-value="xValue"
            @update:model-value="actions.updateProp('x', $event)"
            @commit="(v: number, p: number) => actions.commitProp('x', v, p)"
            @cancel="actions.cancelProp('x')"
          />
        </Tip>
        <Tip :label="panels.yAxis">
          <NumberField
            icon="Y"
            data-property="y"
            :aria-label="panels.yAxis"
            :model-value="yValue"
            @update:model-value="actions.updateProp('y', $event)"
            @commit="(v: number, p: number) => actions.commitProp('y', v, p)"
            @cancel="actions.cancelProp('y')"
          />
        </Tip>
      </PanelGrid>

      <PanelGrid v-if="rotates" :columns="2" class="mt-1.5">
        <Tip :label="panels.rotation">
          <NumberField
            suffix="°"
            data-property="rotation"
            :aria-label="panels.rotation"
            :model-value="rotationValue"
            :min="-360"
            :max="360"
            @update:model-value="actions.updateProp('rotation', $event)"
            @commit="(v: number, p: number) => actions.commitProp('rotation', v, p)"
            @cancel="actions.cancelProp('rotation')"
          >
            <template #icon>
              <icon-lucide-rotate-cw class="size-3" />
            </template>
          </NumberField>
        </Tip>
        <div class="flex h-6 items-center justify-end gap-0.5">
          <IconButton :label="panels.flipHorizontal" size="xs" @click="actions.flip('horizontal')">
            <icon-lucide-flip-horizontal-2 class="size-3.5" />
          </IconButton>
          <IconButton :label="panels.flipVertical" size="xs" @click="actions.flip('vertical')">
            <icon-lucide-flip-vertical-2 class="size-3.5" />
          </IconButton>
          <IconButton :label="panels.rotate90" size="xs" @click="actions.rotate(90)">
            <icon-lucide-rotate-cw-square class="size-3.5" />
          </IconButton>
          <IsometricMenu
            v-if="skews"
            :face="isometricFace"
            :skewed="skewed"
            :skew-shown="skewShown"
            @select="actions.setIsometricFace"
            @show-skew="showSkewField(actions.showSkew)"
          />
        </div>
      </PanelGrid>

      <div v-if="skews && skewShown" ref="skewRow">
        <PanelGrid :columns="2" class="mt-1.5">
          <Tip :label="panels.skew">
            <NumberField
              suffix="°"
              data-property="skew"
              :aria-label="panels.skew"
              :model-value="skewValue"
              :min="-MAX_SKEW"
              :max="MAX_SKEW"
              @update:model-value="actions.updateProp('skew', $event)"
              @commit="(v: number, p: number) => actions.commitProp('skew', v, p)"
              @cancel="actions.cancelProp('skew')"
            >
              <template #icon>
                <IconSkew class="size-3" />
              </template>
            </NumberField>
          </Tip>
        </PanelGrid>
      </div>
    </PanelSection>
  </PositionControlsRoot>
</template>
