import { useHead } from '@unhead/vue'
import { computed, ref, useId, watch } from 'vue'

import { errorMessage } from '@open-pencil/std/errors'

import type { ThemeOverrides } from '@/components/ui/theming'
import { provideComponentTheme } from '@/components/ui/theming/context'

import { themeClasses } from './classes/candidates'
import { loadThemeClassCompiler } from './classes/compiler'

let compiler: Promise<(classes: Iterable<string>) => string> | undefined

/**
 * Restyles the shared components below with a theme's overrides, and gives the page the CSS of
 * the classes they name: the active theme's in a window's root component, a draft's in a preview.
 */
export function provideThemeComponents(components: () => ThemeOverrides): void {
  provideComponentTheme(components)

  const classes = computed(() => [...themeClasses(components())].sort())
  const css = ref('')
  let latest = 0
  watch(
    () => classes.value.join(' '),
    async () => {
      const request = ++latest
      if (classes.value.length === 0) {
        css.value = ''
        return
      }
      try {
        compiler ??= loadThemeClassCompiler()
        const build = await compiler
        if (request === latest) css.value = build(classes.value)
      } catch (error) {
        compiler = undefined
        console.error(`The theme's classes could not be built: ${errorMessage(error)}`)
      }
    },
    { immediate: true }
  )
  useHead({ style: [{ key: `theme-classes-${useId()}`, textContent: css }] })
}
