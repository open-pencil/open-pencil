import { getCurrentInstance, onActivated, onDeactivated, shallowRef, type ShallowRef } from 'vue'

import { IS_BROWSER } from '@open-pencil/core/constants'

/**
 * `window` while the component calling this is shown, and null while a `KeepAlive` keeps it
 * hidden, as a host keeps a tab's editor that another tab replaced. Listen on it rather than on
 * `window`, so keys meant for what is in front never reach an editor in the back.
 */
export function useActiveWindow(): ShallowRef<Window | null> {
  const shown = () => (IS_BROWSER ? window : null)
  const target = shallowRef<Window | null>(shown())
  if (!getCurrentInstance()) return target
  onDeactivated(() => {
    target.value = null
  })
  onActivated(() => {
    target.value = shown()
  })
  return target
}
