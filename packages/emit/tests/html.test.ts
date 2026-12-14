import { describe, expect, test } from 'bun:test'

import { html } from '@open-pencil/emit'

describe('raw text elements', () => {
  test('keep closing tags inside the element', () => {
    expect(html.rawTextElement('style', '.a::after { content: "</style><b>" }')).toBe(
      '<style>.a::after { content: "<\\/style><b>" }</style>'
    )
    expect(html.rawTextElement('script', 'const s = "</SCRIPT> </style>"')).toBe(
      '<script>const s = "<\\/SCRIPT> <\\/style>"</script>'
    )
  })

  test('leave other markup in the text as it is', () => {
    expect(html.rawText('a < b && c > d </div>')).toBe('a < b && c > d </div>')
    // Code that reads `<!--` outside a string, such as a regular expression, stays valid.
    expect(html.rawText('const re = /<!--/u')).toBe('const re = /<!--/u')
  })
})
