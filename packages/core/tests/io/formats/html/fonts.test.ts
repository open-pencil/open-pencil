import { describe, expect, test } from 'bun:test'

import type { DesignDocument } from '@open-pencil/dom-css'
import { DEFAULT_FONT_FAMILY } from '@open-pencil/scene-graph/constants'

import { resolvePageFontFamilies, type GenericFontFamily } from '#core/io/formats/html/fonts'

/** A page whose one paragraph asks for `list`. */
function page(list: string): DesignDocument {
  return {
    type: 'document',
    children: [
      {
        type: 'element',
        tagName: 'p',
        attrs: {},
        children: [{ type: 'text', text: 'Hello' }],
        computedStyle: { 'font-family': list }
      }
    ]
  }
}

async function resolved(list: string, genericFamily?: GenericFontFamily): Promise<string> {
  const styled = page(list)
  await resolvePageFontFamilies(styled, new Map(), genericFamily)
  const [paragraph] = styled.children
  return paragraph.type === 'element' ? (paragraph.computedStyle?.['font-family'] ?? '') : ''
}

/** A Mac's generic families, as the desktop app reads them from fontique. */
const MAC_GENERICS: Record<string, string> = {
  '-apple-system': 'SF Pro',
  'system-ui': 'SF Pro',
  'sans-serif': 'Helvetica',
  monospace: 'Courier'
}

function macGenerics(asked: string[] = []): GenericFontFamily {
  return async (name) => {
    asked.push(name)
    return MAC_GENERICS[name] ?? null
  }
}

describe('font-family lists with the platform’s generic families', () => {
  test('sets a system font stack in the platform’s system font, installed or not', async () => {
    const list = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    expect(await resolved(list, macGenerics())).toBe('"SF Pro"')
  })

  test('passes over a generic the platform draws in no family, to the next in the list', async () => {
    // fontique names no family for `ui-monospace` on macOS, and Blitz then reads the next one.
    expect(await resolved('ui-monospace, "Not Installed Mono", monospace', macGenerics())).toBe(
      '"Courier"'
    )
  })

  test('takes a quoted name as a family’s own, never a generic', async () => {
    const asked: string[] = []
    await resolved('"sans-serif", monospace', macGenerics(asked))
    expect(asked).toEqual(['monospace'])
  })

  test('sets a list with no family there is a font for in the platform’s sans-serif', async () => {
    expect(await resolved('"Not Installed Sans"', macGenerics())).toBe('"Helvetica"')
  })

  test('keeps the importer’s own families where the host names none', async () => {
    expect(await resolved('system-ui')).toBe(`"${DEFAULT_FONT_FAMILY}"`)
  })
})
