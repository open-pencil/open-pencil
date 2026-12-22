import { describe, expect, test } from 'bun:test'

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
    `${CARD}${CARD}`,
    `**${CARD}**`,
    `| Layer |\n| --- |\n| (${CARD}) |`
  ])('a reference is its element in %s', async (markdown) => {
    expect(await parsed(markdown)).toContain(element)
  })

  test('other links stay links, and code stays code', async () => {
    const nodes = await parsed(`See [docs](https://x.dev) and \`${CARD}\``)
    expect(nodes).toContain('"href":"https://x.dev"')
    expect(nodes).not.toContain(CHAT_REFERENCE)
  })
})
