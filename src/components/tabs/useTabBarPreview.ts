import { useTimeoutFn } from '@vueuse/core'
import { computed, shallowRef } from 'vue'

/** How long the pointer rests on a tab before the first card shows. */
const TAB_PREVIEW_OPEN_DELAY_MS = 300

/**
 * Which tab shows its preview card, and where. The first card waits for the pointer to rest; once
 * one has shown, moving along the tabs swaps it at once, until the pointer leaves the tabs. A
 * press hides it until the pointer moves to another tab; keyboard focus shows it at once.
 */
export function useTabBarPreview() {
  const hovered = shallowRef<{ id: string; anchor: HTMLElement } | null>(null)
  /** Keyboard focus opened the card, which stays while the tabs scroll to the focused one. */
  let byFocus = false
  const shown = shallowRef(false)
  /** A card has shown since the pointer came onto the tabs, so the next one needs no wait. */
  let warm = false
  /** The tab pressed last, whose card stays hidden until the pointer moves on. */
  let pressedId: string | null = null

  const { start, stop } = useTimeoutFn(
    () => {
      shown.value = true
      warm = true
    },
    TAB_PREVIEW_OPEN_DELAY_MS,
    { immediate: false }
  )

  /** The pointer or focus came to a tab; null for one without a preview, such as Home. */
  function enter(id: string | null, anchor: HTMLElement, { at = false } = {}): void {
    stop()
    if (id !== pressedId) pressedId = null
    if (id === null || id === pressedId) {
      hovered.value = null
      shown.value = false
      return
    }
    hovered.value = { id, anchor }
    byFocus = at
    if (warm || at) {
      shown.value = true
      warm = true
    } else {
      shown.value = false
      start()
    }
  }

  /** The pointer left the tabs, or focus left the tab bar. */
  function leave(): void {
    stop()
    hovered.value = null
    shown.value = false
    warm = false
    byFocus = false
    pressedId = null
  }

  /** The tabs scrolled: a card the pointer opened goes, one keyboard focus opened stays. */
  function scrolled(): void {
    if (!byFocus) dismiss()
  }

  /** A press on a tab hides the card. */
  function dismiss(): void {
    stop()
    pressedId = hovered.value?.id ?? null
    byFocus = false
    hovered.value = null
    shown.value = false
  }

  return {
    /** The tab whose card shows, with the element it hangs from; null while none does. */
    current: computed(() => (shown.value ? hovered.value : null)),
    enter,
    leave,
    dismiss,
    scrolled
  }
}
