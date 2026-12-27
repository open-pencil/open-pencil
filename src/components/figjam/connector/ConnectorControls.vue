<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { ConnectorLineType, StrokeCap } from '@open-pencil/scene-graph'
import type { FigJamColorName } from '@open-pencil/scene-graph/figjam'
import { useMessages } from '@open-pencil/vue/i18n'

import { useConnectorOptions } from '@/components/figjam/connector/options'
import FigJamPalette from '@/components/figjam/FigJamPalette.vue'
import { CONNECTOR_LINE_TYPE_ICONS } from '@/components/icons/connectors'
import StrokeCapSelect from '@/components/stroke-cap/StrokeCapSelect.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import theme from '@/theme/figjam/controls'

/**
 * A connector's line, as FigJam's selection toolbar sets it: its colour from FigJam's palette,
 * Thick and Dashed as toggles, its line type, and the caps at its ends.
 */
const {
  lineType,
  startCap,
  endCap,
  color = null,
  thick = false,
  dashed = false
} = defineProps<{
  lineType: ConnectorLineType | null
  startCap: StrokeCap | null
  endCap: StrokeCap | null
  color?: FigJamColorName | null
  thick?: boolean
  dashed?: boolean
}>()

const emit = defineEmits<{
  'update:lineType': [value: ConnectorLineType]
  'update:startCap': [value: StrokeCap]
  'update:endCap': [value: StrokeCap]
  'update:color': [value: FigJamColorName]
  'update:thick': [value: boolean]
  'update:dashed': [value: boolean]
}>()

const panels = useMessages('panels')
const styles = tv(theme)()

const { lineOptions } = useConnectorOptions()

const selectedLine = computed<ConnectorLineType>({
  get: () => lineType ?? 'ELBOWED',
  set: (value) => emit('update:lineType', value)
})
</script>

<template>
  <div :class="styles.root()">
    <div>
      <div :class="styles.header()">
        <span :class="styles.label()">{{ panels.connectorColor }}</span>
        <div class="flex items-center gap-0.5">
          <IconButton
            toggle
            :label="panels.connectorThick"
            :active="thick"
            data-property="connector-thick"
            @click="emit('update:thick', !thick)"
          >
            <icon-lucide-minus class="size-3.5 [stroke-width:4]" />
          </IconButton>
          <IconButton
            toggle
            :label="panels.connectorDashed"
            :active="dashed"
            data-property="connector-dashed"
            @click="emit('update:dashed', !dashed)"
          >
            <icon-lucide-circle-dashed class="size-3.5" />
          </IconButton>
        </div>
      </div>
      <FigJamPalette
        :label="panels.connectorColor"
        :selected="color"
        @select="emit('update:color', $event)"
      />
    </div>
    <PanelFieldGroup :label="panels.connectorLine">
      <AppSelect
        v-model="selectedLine"
        :label="panels.connectorLine"
        :options="lineOptions"
        data-property="connector-line"
      >
        <template #leading>
          <component :is="CONNECTOR_LINE_TYPE_ICONS[selectedLine]" :class="styles.leadingIcon()" />
        </template>
        <template #option="{ option }">
          <span :class="styles.option()">
            <component :is="CONNECTOR_LINE_TYPE_ICONS[option.value]" :class="styles.optionIcon()" />
            {{ option.label }}
          </span>
        </template>
      </AppSelect>
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.connectorStart">
      <StrokeCapSelect
        side="start"
        :cap="startCap ?? 'NONE'"
        :label="panels.connectorStart"
        data-property="connector-start-cap"
        @select="emit('update:startCap', $event)"
      />
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.connectorEnd">
      <StrokeCapSelect
        side="end"
        :cap="endCap ?? 'NONE'"
        :label="panels.connectorEnd"
        data-property="connector-end-cap"
        @select="emit('update:endCap', $event)"
      />
    </PanelFieldGroup>
  </div>
</template>
