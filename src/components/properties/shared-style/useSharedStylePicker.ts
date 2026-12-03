import { computed } from 'vue'

import type { SharedStyleKind } from '@open-pencil/scene-graph'
import { MIXED } from '@open-pencil/vue/controls/node-props'
import { useSharedStyleBinding } from '@open-pencil/vue/controls/shared-style'
import { useMessages } from '@open-pencil/vue/i18n'

export function useSharedStylePicker(kind: SharedStyleKind) {
  const panels = useMessages('panels')
  const binding = useSharedStyleBinding(kind)
  const { active, styleId, styles, libraryStyles } = binding
  const visible = computed(
    () =>
      active.value &&
      (styles.value.length > 0 || libraryStyles.value.length > 0 || styleId.value !== null)
  )
  const libraryIds = computed(() => new Set(libraryStyles.value.map((style) => style.id)))
  const hasStyle = computed(() => styleId.value !== null)
  const value = computed(() => (styleId.value === MIXED ? 'MIXED' : (styleId.value ?? 'NONE')))
  const options = computed(() => {
    const result: Array<{ value: string; label: string; group?: string }> = [
      { value: 'NONE', label: panels.value.none }
    ]
    if (styleId.value === MIXED) result.unshift({ value: 'MIXED', label: panels.value.mixed })
    for (const style of styles.value) result.push({ value: style.id, label: style.name })
    if (
      typeof styleId.value === 'string' &&
      !styles.value.some((style) => style.id === styleId.value)
    ) {
      result.push({ value: styleId.value, label: panels.value.missingStyle({ id: styleId.value }) })
    }
    // A library's styles the file does not hold yet follow its own, grouped by library.
    for (const style of libraryStyles.value)
      result.push({ value: style.id, label: style.name, group: style.libraryName })
    return result
  })
  /** The options as `AppSelect` groups: the file's own, then each library's under its name. */
  const groups = computed(() => {
    // A Map keeps any library name as a key, where an object would not keep `__proto__`.
    const byGroup = new Map<string, typeof options.value>()
    for (const option of options.value) {
      const key = option.group ?? ''
      const group = byGroup.get(key)
      if (group) group.push(option)
      else byGroup.set(key, [option])
    }
    return [...byGroup].map(([label, entries]) => ({ label: label || undefined, options: entries }))
  })
  function update(next: string) {
    if (next === 'MIXED') return
    if (next === 'NONE') binding.unbind()
    else if (libraryIds.value.has(next)) binding.bindLibrary(next)
    else binding.bind(next)
  }
  return { visible, hasStyle, value, options, groups, update }
}
