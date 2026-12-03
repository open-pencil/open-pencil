import { defineMarkdownComponent } from '@comark/vue'
import attributes from 'comark/plugins/attributes'
import components from 'comark/plugins/components'
import taskList from 'comark/plugins/task-list'
import { defineComponent, h, type Component, type PropType, type VNode } from 'vue'

import { instanceKey, type SpecBundle, type SpecBundleValue } from './index'

/** Class names the rendered parts take, for a page's own styles. */
export const SPEC_CLASSES = {
  token: 'op-spec-token',
  swatch: 'op-spec-swatch',
  table: 'op-spec-tokens',
  instance: 'op-spec-instance',
  missing: 'op-spec-missing'
} as const

function swatch(color: string): VNode {
  return h('span', {
    class: SPEC_CLASSES.swatch,
    style: {
      display: 'inline-block',
      width: '0.8em',
      height: '0.8em',
      borderRadius: '0.2em',
      verticalAlign: '-0.05em',
      marginInlineEnd: '0.25em',
      background: color
    },
    'aria-hidden': 'true'
  })
}

function value(shown: SpecBundleValue): VNode[] {
  return [...(shown.color ? [swatch(shown.color)] : []), h('span', shown.text)]
}

/**
 * The elements a spec's components render as, from `bundle`: a `:token` as its value, a
 * `::tokens` table by mode, and an `::instance` as the image of it the editor drew. One the
 * bundle has nothing for shows what the Markdown names.
 */
export function specElements(bundle: SpecBundle): Record<string, Component> {
  const token = defineComponent({
    name: 'SpecToken',
    props: { name: { type: String, default: '' } },
    setup(props) {
      return () => {
        if (!Object.hasOwn(bundle.tokens, props.name))
          return h('code', { class: SPEC_CLASSES.missing }, props.name)
        const shown = bundle.tokens[props.name]
        return h('span', { class: SPEC_CLASSES.token, 'data-token': props.name }, value(shown))
      }
    }
  })
  const tokens = defineComponent({
    name: 'SpecTokens',
    props: { collection: { type: String, default: '' } },
    setup(props) {
      return () => {
        if (!Object.hasOwn(bundle.tables, props.collection))
          return h('code', { class: SPEC_CLASSES.missing }, props.collection)
        const table = bundle.tables[props.collection]
        return h('table', { class: SPEC_CLASSES.table }, [
          h('thead', [
            h(
              'tr',
              [table.name, ...table.modes].map((title) => h('th', title))
            )
          ]),
          h(
            'tbody',
            table.rows.map((row) =>
              h('tr', [h('td', row.name), ...row.values.map((cell) => h('td', value(cell)))])
            )
          )
        ])
      }
    }
  })
  const instance = defineComponent({
    name: 'SpecInstance',
    inheritAttrs: false,
    // Left out, as an instance written with `of` leaves it, so its key is the one Core wrote.
    props: { component: { type: String as PropType<string | undefined>, default: undefined } },
    setup(props, { attrs }) {
      return () => {
        const named = props.component ?? attrs.of ?? attrs.componentId
        const label = typeof named === 'string' ? named : ''
        const src = bundle.instances[instanceKey({ ...attrs, component: props.component })]
        if (!src) return h('code', { class: SPEC_CLASSES.missing }, label)
        // Drawn at twice its size, so it shows at its own size and stays sharp on dense screens.
        return h('img', { class: SPEC_CLASSES.instance, src, srcset: `${src} 2x`, alt: label })
      }
    }
  })
  return { token, tokens, instance }
}

/**
 * A `<Markdown>` component that renders `bundle`'s spec, read as the editor reads it, with
 * `specElements`; give it `bundle.markdown` as its `value`. Pass `components` for the rest of the Markdown.
 */
export function defineSpecComponent(
  bundle: SpecBundle,
  options: { name?: string; components?: Record<string, Component> } = {}
) {
  return defineMarkdownComponent({
    name: options.name ?? 'SpecMarkdown',
    plugins: [components(), attributes(), taskList()],
    components: { ...options.components, ...specElements(bundle) }
  })
}
