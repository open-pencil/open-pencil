import { expect, test } from 'bun:test'

import { instanceKey, readSpecBundle, SPEC_BUNDLE_FORMAT, type SpecBundle } from '#comark/index'
import { defineSpecComponent } from '#comark/vue'
import { createSSRApp, h, Suspense } from 'vue'
import { renderToString } from 'vue/server-renderer'

const BUNDLE: SpecBundle = {
  format: SPEC_BUNDLE_FORMAT,
  markdown:
    '# Brand\n\nPrimary is :token{name="color/primary"}.\n\n::tokens{collection="Colors"}\n::\n\n::instance{component="Badge" :w="80"}\n::\n\n::instance{of="Pill"}\n::\n',
  tokens: { 'color/primary': { text: '#3366FF', color: '#3366FF' } },
  tables: {
    Colors: {
      name: 'Colors',
      modes: ['Light', 'Dark'],
      rows: [
        {
          name: 'color/primary',
          values: [
            { text: '#3366FF', color: '#3366FF' },
            { text: '#000000', color: '#000000' }
          ]
        }
      ]
    }
  },
  instances: {
    [instanceKey({ component: 'Badge', w: 80 })]: 'data:image/png;base64,AAAA',
    [instanceKey({ of: 'Pill' })]: 'data:image/png;base64,BBBB'
  }
}

async function render(bundle: SpecBundle): Promise<string> {
  const Spec = defineSpecComponent(bundle)
  const app = createSSRApp({
    render: () => h(Suspense, null, { default: () => h(Spec, { value: bundle.markdown }) })
  })
  return renderToString(app)
}

test('renders a spec with its token values, token tables, and instance images', async () => {
  const html = await render(BUNDLE)
  expect(html).toContain('<h1')
  expect(html).toContain('data-token="color/primary"')
  expect(html).toContain('#3366FF</span>')
  expect(html).toContain('<th>Dark</th>')
  expect(html).toContain('<td>color/primary</td>')
  expect(html).toContain('src="data:image/png;base64,AAAA" srcset="data:image/png;base64,AAAA 2x"')
  expect(html).toContain('srcset="data:image/png;base64,BBBB 2x" alt="Pill"')
})

test('shows what the Markdown names where the bundle has nothing for it', async () => {
  const html = await render({ ...BUNDLE, tokens: {}, tables: {}, instances: {} })
  expect(html).toContain('<code class="op-spec-missing">color/primary</code>')
  expect(html).toContain('<code class="op-spec-missing">Colors</code>')
  expect(html).toContain('<code class="op-spec-missing">Badge</code>')
  expect(html).toContain('<code class="op-spec-missing">Pill</code>')
})

test('reads a bundle and refuses another format', () => {
  expect(readSpecBundle(JSON.stringify(BUNDLE))).toEqual({ ok: true, bundle: BUNDLE })
  const other = readSpecBundle(JSON.stringify({ ...BUNDLE, format: 'other' }))
  expect(other.ok).toBe(false)
})
