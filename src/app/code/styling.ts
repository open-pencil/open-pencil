import { useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'

import { COMPONENT_STYLINGS, type ComponentStyling } from '@open-pencil/dom-css/export'

// Kept under a new key, written only once a styling is chosen: the old one held the earlier
// default for everyone who opened the tab, which no choice of theirs set.
const stored = useLocalStorage<string>('open-pencil:code-styling-choice', 'tailwind', {
  writeDefaults: false
})

/** Whether a stored or chosen value is a styling the Code tab offers. */
export function isStyling(value: string): value is ComponentStyling {
  return COMPONENT_STYLINGS.some((styling) => styling === value)
}

/**
 * How the Code tab styles generated HTML and components, remembered across sessions: Tailwind
 * utilities by default, which read shorter than a stylesheet beside the markup.
 */
export const codeStyling = computed<ComponentStyling>({
  get: () => (isStyling(stored.value) ? stored.value : 'tailwind'),
  set: (value) => {
    stored.value = value
  }
})
