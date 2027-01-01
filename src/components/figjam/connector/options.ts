import { computed } from 'vue'

import type { ConnectorLineType } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import { useStrokeCapOptions } from '@/components/stroke-cap/options'

/** A connector's line types and the caps FigJam offers at its ends, as menu options. */
export function useConnectorOptions() {
  const panels = useMessages('panels')
  const { none, heads } = useStrokeCapOptions()
  const lineOptions = computed<Array<{ value: ConnectorLineType; label: string }>>(() => [
    { value: 'ELBOWED', label: panels.value.connectorElbowed },
    { value: 'STRAIGHT', label: panels.value.connectorStraight },
    { value: 'CURVED', label: panels.value.connectorCurved }
  ])
  const capOptions = computed(() => [none.value, ...heads.value])
  return { lineOptions, capOptions }
}
