import { defineMarkdownComponent } from '@comark/vue'
import type { Component } from 'vue'

import type { SpecBundle } from './schema'
import { specBundle } from './tree'

/**
 * A `<Markdown>` component that renders `bundle`'s spec, read as the editor reads it, its tokens,
 * tables and instances resolved from the bundle; give it `bundle.markdown` as its `value`. Pass
 * `components` to render the rest of the Markdown with your own elements.
 */
export function defineSpecComponent(
  bundle: SpecBundle,
  options: { name?: string; components?: Record<string, Component> } = {}
) {
  return defineMarkdownComponent({
    name: options.name ?? 'SpecMarkdown',
    plugins: specBundle(bundle),
    components: options.components ?? {}
  })
}
