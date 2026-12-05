import { describe, expect, test } from 'bun:test'

import { lint, ruleDiagnostics } from '#oxlint-plugin-tests/helpers/lint'

const rule = '@open-pencil/runtime/no-implicit-locale'
const rules = { [rule]: 'error' }

describe('@open-pencil/runtime/no-implicit-locale', () => {
  test.each([
    'a.localeCompare(b)',
    'a.localeCompare(b, undefined, { numeric: true })',
    'text.toLocaleUpperCase()',
    'text.toLocaleLowerCase(undefined)',
    'count.toLocaleString()',
    'date.toLocaleDateString()',
    'date.toLocaleTimeString()',
    'new Intl.NumberFormat()',
    "new Intl.Segmenter(undefined, { granularity: 'word' })",
    'Intl.DateTimeFormat()',
    "new Intl['Collator']()"
  ])('rejects %s', async (source) => {
    expect(ruleDiagnostics(await lint(source, rules), rule)).toHaveLength(1)
  })

  test.each([
    "a.localeCompare(b, 'en')",
    'a.localeCompare(b, locale, { numeric: true })',
    "text.toLocaleUpperCase('tr')",
    'text.toUpperCase()',
    'count.toLocaleString(locale)',
    "new Intl.NumberFormat('en-US')",
    "new Intl.Segmenter('und', { granularity: 'grapheme' })",
    'new Intl.Locale()',
    'value.toString()',
    'a.localeCompare(...args)',
    'new Intl.Collator(...locales)'
  ])('accepts %s', async (source) => {
    expect(ruleDiagnostics(await lint(source, rules), rule)).toHaveLength(0)
  })
})
