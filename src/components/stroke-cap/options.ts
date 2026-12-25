import { computed } from 'vue'

import type { StrokeCap } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import type { AppSelectOption } from '@/components/ui/select/select'

/**
 * The caps an end of a stroke or a connector takes, as menu options: no cap, plain, and heads.
 * A stroke's menu lists the circle before the diamond, as Figma's does.
 */
export function useStrokeCapOptions() {
  const text = useMessages('panels/stroke')
  const none = computed<AppSelectOption<StrokeCap>>(() => ({
    value: 'NONE',
    label: text.value.strokeCapNone
  }))
  const plain = computed<AppSelectOption<StrokeCap>[]>(() => [
    { value: 'ROUND', label: text.value.strokeEndpointRound },
    { value: 'SQUARE', label: text.value.strokeEndpointSquare }
  ])
  const lead = computed<AppSelectOption<StrokeCap>[]>(() => [
    { value: 'ARROW_LINES', label: text.value.strokeCapArrowLines },
    { value: 'ARROW_EQUILATERAL', label: text.value.strokeCapArrowEquilateral },
    { value: 'TRIANGLE_FILLED', label: text.value.strokeCapTriangleFilled }
  ])
  const diamond = computed<AppSelectOption<StrokeCap>>(() => ({
    value: 'DIAMOND_FILLED',
    label: text.value.strokeCapDiamondFilled
  }))
  const circle = computed<AppSelectOption<StrokeCap>>(() => ({
    value: 'CIRCLE_FILLED',
    label: text.value.strokeCapCircleFilled
  }))
  const heads = computed(() => [...lead.value, diamond.value, circle.value])
  const strokeHeads = computed(() => [...lead.value, circle.value, diamond.value])
  return { none, plain, heads, strokeHeads }
}
