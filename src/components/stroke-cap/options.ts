import { computed } from 'vue'

import type { StrokeCap } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import type { AppSelectOption } from '@/components/ui/select/select'

/** The caps an end of a stroke or a connector takes, as menu options: no cap, plain, and heads. */
export function useStrokeCapOptions() {
  const text = useMessages('panels/stroke')
  const none = computed<AppSelectOption<StrokeCap>>(() => ({
    value: 'NONE',
    label: text.value.strokeCapNone
  }))
  const plain = computed<AppSelectOption<StrokeCap>[]>(() => [
    { value: 'ROUND', label: text.value.strokeCapRound },
    { value: 'SQUARE', label: text.value.strokeCapSquare }
  ])
  const heads = computed<AppSelectOption<StrokeCap>[]>(() => [
    { value: 'ARROW_LINES', label: text.value.strokeCapArrowLines },
    { value: 'ARROW_EQUILATERAL', label: text.value.strokeCapArrowEquilateral },
    { value: 'TRIANGLE_FILLED', label: text.value.strokeCapTriangleFilled },
    { value: 'DIAMOND_FILLED', label: text.value.strokeCapDiamondFilled },
    { value: 'CIRCLE_FILLED', label: text.value.strokeCapCircleFilled }
  ])
  return { none, plain, heads }
}
