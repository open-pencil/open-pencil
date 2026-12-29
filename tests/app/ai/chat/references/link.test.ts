import { describe, expect, test } from 'bun:test'

import { isRecord } from '@open-pencil/std/records'

import {
  findReferences,
  parseReferenceURL,
  referenceLink,
  withReferenceLabels,
  type ChatReference
} from '@/app/ai/chat/references/link'
import { CHAT_REFERENCE, referencePlugin } from '@/app/ai/chat/references/plugin'
import { createMarkdownParser } from '@/app/shell/markdown/config'

describe('chat references', () => {
  test('a link round-trips its kind, ID, and label', () => {
    const link = referenceLink({ kind: 'node', id: '12:34', label: 'Hero [main]' })
    expect(link).toBe('[Hero \\[main\\]](openpencil://node/12%3A34)')
    expect(findReferences(`See ${link}.`)).toEqual([
      {
        reference: { kind: 'node', id: '12:34', label: 'Hero [main]' },
        start: 4,
        end: 4 + link.length
      }
    ])
  })

  test('reads what a model writes by hand, and nothing that is not a reference', () => {
    expect(
      findReferences('[Card](openpencil://node/1:2) and [Home](openpencil://page/0:1)').map(
        ({ reference }) => reference
      )
    ).toEqual([
      { kind: 'node', id: '1:2', label: 'Card' },
      { kind: 'page', id: '0:1', label: 'Home' }
    ])
    expect(findReferences('[site](https://example.com) [x](openpencil://file/1)')).toEqual([])
    expect(parseReferenceURL('openpencil://skill/brand-review')).toEqual({
      kind: 'skill',
      id: 'brand-review'
    })
    expect(parseReferenceURL('openpencil://node/1/2')).toBeNull()
  })

  test('only what Markdown reads as a link is a reference', () => {
    const link = '[Card](openpencil://node/1:2)'
    for (const text of [
      `\`${link}\``,
      `\`\`\`\n${link}\n\`\`\``,
      `    ${link}`,
      `!${link}`,
      `\\${link}`
    ]) {
      expect(findReferences(text)).toEqual([])
    }
    expect(
      findReferences('[A](<openpencil://node/1:2>) [B](openpencil://node/3:4 "B")').map(
        ({ reference }) => reference
      )
    ).toEqual([
      { kind: 'node', id: '1:2', label: 'A' },
      { kind: 'node', id: '3:4', label: 'B' }
    ])
  })

  test('a bracket before a reference stays out of its label', () => {
    expect(withReferenceLabels('See [[Hero](openpencil://node/1:2)]')).toBe('See [Hero]')
  })

  test('plain text keeps only the labels', () => {
    expect(withReferenceLabels('Make [Hero](openpencil://node/1:2) wider')).toBe('Make Hero wider')
  })
})

const PUNCTUATION = [...'!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~']

/** Labels that Markdown would read as something else if a link wrote them as they are. */
const LABELS = [
  PUNCTUATION.join(''),
  ...PUNCTUATION.flatMap((mark) => [mark, `a${mark}b`, `${mark}${mark}a${mark}${mark}`]),
  'x\\',
  '\\\\',
  'a\\*b',
  'Hero [main]',
  'Hero [main',
  'main] Hero',
  '[[a]]',
  ']a[',
  '`code`',
  '``a`b``',
  '*Hero*',
  '__init__',
  'nav_item_',
  '~~old~~',
  '<b>bold</b>',
  '<https://x.dev>',
  '<a@b.dev>',
  '![icon](x.png)',
  '[x](openpencil://node/1:2)',
  '&amp;',
  '&#35; &copy',
  'Tom & Jerry',
  'Card-2',
  'icon/close',
  '# Title',
  '1. Step',
  '> Note',
  '- Item',
  'On :hover {x}',
  '| cell |',
  '👩‍💻 Card 🇺🇸',
  '(Card)',
  '.hidden',
  'Card.'
]

async function comarkLabels(markdown: string): Promise<unknown[]> {
  const parse = await createMarkdownParser(false, undefined, [referencePlugin()])
  const labels: unknown[] = []
  JSON.stringify((await parse(markdown)).nodes, (_key, value: unknown) => {
    if (Array.isArray(value) && value[0] === CHAT_REFERENCE && isRecord(value[1])) {
      labels.push(value[1].label)
    }
    return value
  })
  return labels
}

describe('a reference link keeps its label as written', () => {
  test.each(LABELS)('%s', async (label) => {
    const reference: ChatReference = { kind: 'node', id: '1:2', label }
    const link = referenceLink(reference)
    for (const [before, after] of [
      ['See ', ' here'],
      ['| ', ' |\n| --- |']
    ] as const) {
      const text = `${before}${link}${after}`
      const start = before.length
      expect(findReferences(text)).toEqual([{ reference, start, end: start + link.length }])
      expect(await comarkLabels(text)).toEqual([label])
    }
  })

  test('a name keeps the punctuation Markdown would not read', () => {
    for (const label of ['Card-2', 'icon/close', '(Card)', 'On :hover {x}', '"A" #2!']) {
      expect(referenceLink({ kind: 'node', id: '1', label })).toBe(
        `[${label}](openpencil://node/1)`
      )
    }
  })
})
