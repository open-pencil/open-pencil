import * as v from 'valibot'

import { detectMermaidDiagram, parseFlowchart } from '@open-pencil/mermaid'
import { besideContent } from '@open-pencil/scene-graph/coordinate'
import { errorMessage } from '@open-pencil/std/errors'

import { graphOf } from '#core/figma-api/graph'
import { prepareSlotInsertion } from '#core/figma-api/slots'
import { addFlowchart } from '#core/io/formats/mermaid'
import { toolNumber, defineTool } from '#core/tools/schema'

export const importMermaid = defineTool({
  name: 'import_mermaid',

  description:
    'Import a Mermaid flowchart (`flowchart` or `graph`) as FigJam layers laid out without overlaps: nodes as shapes with text, subgraphs as sections, edges as elbowed connectors with their arrowheads, line style, and label. classDef, class, and style colours carry over. Without x and y it goes to the right of what the parent holds. Returns the layer id of every node, subgraph, and edge by Mermaid id.',
  execution: { kind: 'async', mutation: 'document' },
  input: v.strictObject({
    mermaid: v.pipe(
      v.string(),
      v.description('Mermaid flowchart source (e.g. "flowchart LR\\n  A[Start] --> B{Ready?}")')
    ),
    parent_id: v.optional(v.pipe(v.string(), v.description('Parent node ID (default: the page)'))),
    x: v.optional(toolNumber(v.pipe(v.number(), v.description('X of the diagram’s left edge')))),
    y: v.optional(toolNumber(v.pipe(v.number(), v.description('Y of the diagram’s top edge'))))
  }),
  execute: async (figma, args) => {
    if (detectMermaidDiagram(args.mermaid) !== 'flowchart') {
      return {
        error: 'Only Mermaid flowcharts, starting with `flowchart` or `graph`, are supported'
      }
    }
    let chart
    try {
      chart = parseFlowchart(args.mermaid)
    } catch (error) {
      return { error: errorMessage(error) }
    }
    const graph = graphOf(figma)
    const parentId = args.parent_id ?? figma.currentPage.id
    if (!graph.getNode(parentId)) return { error: `Parent ${parentId} not found` }
    prepareSlotInsertion(graph, parentId, 'import_mermaid')
    const beside = besideContent(graph, parentId)
    const topLeft = { x: args.x ?? beside.x, y: args.y ?? beside.y }
    const result = await addFlowchart(graph, parentId, chart, { topLeft })
    return {
      ids: result.ids,
      nodes: Object.fromEntries(result.layers),
      connectors: Object.fromEntries(result.connectors)
    }
  }
})
