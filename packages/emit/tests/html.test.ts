import { describe, expect, test } from 'bun:test'

import { es, html } from '@open-pencil/emit'

describe('style elements', () => {
  test('keep a closing tag in a value inside the stylesheet', () => {
    expect(html.styleElement('.a::after { content: "</STYLE><b>" }')).toBe(
      '<style>.a::after { content: "<\\/STYLE><b>" }</style>'
    )
  })

  test('leave other markup in a stylesheet as it is', () => {
    const css = '<!-- .a > .b { color: red } -->'
    expect(html.styleElement(css)).toBe(`<style>${css}</style>`)
  })
})

describe('strings in printed modules', () => {
  test('cannot close or swallow the script element a module is embedded in', () => {
    const module = es.fill(es.parseModule('const label = $label'), {
      $label: es.string('<!--<script></script>')
    })
    const code = es.printModule(module)
    // `<!--` and a closing tag are what end or swallow it; an opening tag alone is only text.
    expect(code).not.toMatch(/<!--|<\/script/i)
    expect(es.parseModule(code)).toMatchObject({
      body: [{ declarations: [{ init: { value: '<!--<script></script>' } }] }]
    })
  })
})
