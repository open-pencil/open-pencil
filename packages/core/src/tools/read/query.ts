import * as v from 'valibot'

import { errorMessage } from '@open-pencil/std/errors'

import { graphOf } from '#core/figma-api/graph'
import { toolNumber, defineTool } from '#core/tools/schema'
import { queryByXPath } from '#core/xpath'

/** `query_nodes`: the layers a selector matches, with each text layer's text. */
export interface QueryNodesResult {
  count: number
  nodes: { id: string; name: string; type: string; text?: string }[]
}

export const queryNodes = defineTool({
  name: 'query_nodes',
  description: `Query nodes using XPath selectors. Returns id, name, and type, plus text for TEXT nodes. Node types are element names (FRAME, TEXT, RECTANGLE, ELLIPSE, etc.). Attributes: id, name, width, height, x, y, visible, opacity, cornerRadius, fontSize, fontFamily, fontWeight, layoutMode, itemSpacing, paddingTop/Right/Bottom/Left, strokeWeight, rotation, locked, blendMode, text, lineHeight, letterSpacing.

Examples:
//FRAME[@width < 300] — frames narrower than 300px
//COMPONENT[starts-with(@name, 'Button')] — components starting with "Button"
//SECTION//TEXT — all text nodes inside sections
//TEXT[contains(@text, 'Hello')] — text nodes containing "Hello"
//*[@id='1:2']//TEXT[not(ancestor-or-self::*[@visible='false'])] — visible text inside a frame, in layer order`,
  execution: { kind: 'async', mutation: 'none' },
  exposure: { webmcp: false },
  input: v.strictObject({
    selector: v.pipe(v.string(), v.description('XPath selector')),
    page: v.optional(v.pipe(v.string(), v.description('Page name (default: current page)'))),
    limit: v.optional(toolNumber(v.pipe(v.number(), v.description('Max results (default: 1000)'))))
  }),
  execute: async (figma, args) => {
    if (args.page !== undefined)
      await figma.root.children.find((page) => page.name === args.page)?.loadAsync()
    try {
      const nodes = await queryByXPath(graphOf(figma), args.selector, {
        page: args.page ?? figma.currentPage.name,
        limit: args.limit
      })
      const result: QueryNodesResult = {
        count: nodes.length,
        nodes: nodes.map((node) => ({
          id: node.id,
          name: node.name,
          type: node.type,
          ...(node.type === 'TEXT' ? { text: node.text } : {})
        }))
      }
      return result
    } catch (err) {
      return { error: `XPath error: ${errorMessage(err)}` }
    }
  }
})
