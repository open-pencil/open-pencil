import { DEFAULT_SHAPE_FILL } from '@open-pencil/core/constants'

/**
 * Returns the default fill that fill editing UIs add. Bind fill colours to variables with
 * `useColorBindingProvider` from `@open-pencil/vue/controls/binding-provider`.
 */
export function useFillControls() {
  return { defaultFill: DEFAULT_SHAPE_FILL }
}
