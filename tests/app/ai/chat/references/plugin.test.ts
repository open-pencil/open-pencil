import { describe, expect, test } from 'bun:test'

import { referenceLink } from '@/app/ai/chat/references/link'
import { CHAT_REFERENCE, referencePlugin } from '@/app/ai/chat/references/plugin'
import { createMarkdownParser } from '@/app/shell/markdown/config'

const CARD = '[Card "A"](openpencil://node/12%3A34)'
const element = JSON.stringify([
  CHAT_REFERENCE,
  { kind: 'node', target: '12:34', label: 'Card "A"' },
  'Card "A"'
])

async function parsed(markdown: string): Promise<string> {
  const parse = await createMarkdownParser(false, undefined, [referencePlugin()])
  return JSON.stringify((await parse(markdown)).nodes)
}

describe('chat reference plugin', () => {
  test.each([
    `Moved ${CARD} up`,
    `**Card** (${CARD}): done`,
    `[${CARD}]`,
    `"${CARD}"`,
    `Header/${CARD}`,
    `**${CARD}**`,
    `| Layer |\n| --- |\n| (${CARD}) |`
  ])('a reference is its element in %s', async (markdown) => {
    expect(await parsed(markdown)).toContain(element)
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
