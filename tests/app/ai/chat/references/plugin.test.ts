import { describe, expect, test } from 'bun:test'

import { referenceLink } from '@/app/ai/chat/references/link'
import { CHAT_REFERENCE, referencePlugin } from '@/app/ai/chat/references/plugin'
import { createMarkdownParser } from '@/app/shell/markdown/config'

const CARD = '[Card "A"](openpencil://node/12%3A34)'
const attributes = { kind: 'node', target: '12:34', label: 'Card "A"' }
const reference = (marks: object = {}) => [CHAT_REFERENCE, { ...attributes, ...marks }, 'Card "A"']
const element = JSON.stringify(reference())

async function tree(markdown: string) {
  const parse = await createMarkdownParser(false, undefined, [referencePlugin()])
  return (await parse(markdown)).nodes
}

const parsed = async (markdown: string) => JSON.stringify(await tree(markdown))

describe('chat reference plugin', () => {
  test.each([
    [`Moved ${CARD} up`, {}],
    [`**${CARD}**`, {}],
    [`**Card** (${CARD}): done`, { before: '(', after: '):' }],
    [`"${CARD}", then`, { before: '"', after: '",' }],
    [`Header/${CARD}`, { before: '/' }],
    [`[${CARD}]`, { before: '[', after: ']' }],
    [`👩‍💻${CARD}🇺🇸`, {}],
    [`| Layer |\n| --- |\n| (${CARD}) |`, { before: '(', after: ')' }]
  ])(
    'a reference is its element, with the punctuation touching it, in %s',
    async (markdown, marks) => {
      const found: unknown[] = []
      JSON.stringify(await tree(markdown), (_key, value: unknown) => {
        if (Array.isArray(value) && value[0] === CHAT_REFERENCE) found.push(value[1])
        return value
      })
      expect(found).toEqual([{ ...attributes, ...marks }])
    }
  )

  test('punctuation is shown once, and spaces stay where a line may break', async () => {
    expect(await parsed(`See (${CARD}) (${CARD}).`)).toBe(
      JSON.stringify([
        [
          'p',
          {},
          'See ',
          reference({ before: '(', after: ')' }),
          ' ',
          reference({ before: '(', after: ').' })
        ]
      ])
    )
  })

  test('references next to each other are each an element', async () => {
    expect((await parsed(`${CARD}${CARD}`)).split(element)).toHaveLength(3)
  })

  test.each([
    '*Hero*',
    'nav_item_',
    '`code`',
    '~~old~~',
    '&amp;',
    '<https://x.dev>',
    'On :hover',
    '{x}'
  ])('a layer named %s keeps its name', async (label) => {
    const nodes = await parsed(`Moved ${referenceLink({ kind: 'node', id: '1:2', label })} up`)
    expect(nodes).toContain(JSON.stringify({ kind: 'node', target: '1:2', label }))
  })

  test('other links stay links, and code stays code', async () => {
    const nodes = await parsed(`See [docs](https://x.dev) and \`${CARD}\``)
    expect(nodes).toContain('"href":"https://x.dev"')
    expect(nodes).not.toContain(CHAT_REFERENCE)
  })
})
