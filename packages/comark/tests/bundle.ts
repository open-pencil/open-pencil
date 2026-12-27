import { instanceKey, SPEC_BUNDLE_FORMAT, type SpecBundle } from '#comark/index'

/** A bundle with a token, a table, and two instances, one named by `of`. */
export const BUNDLE: SpecBundle = {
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
