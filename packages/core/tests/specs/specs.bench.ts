import { bench, group, run } from 'mitata'

import { computeAllLayouts } from '@open-pencil/core/layout'
import {
  createSpecNode,
  parseSpecBlocks,
  readSpecMarkdown,
  renderSpecMarkdown
} from '@open-pencil/core/specs'
import { SceneGraph } from '@open-pencil/scene-graph'

/** A long spec: sections of headings, marked prose, lists, a checklist, quotes, and code. */
function specMarkdown(sections: number): string {
  const body = Array.from({ length: sections }, (_, section) =>
    [
      `## Section ${section + 1}`,
      'Body text with **bold**, *italic*, `code`, and a [link](https://openpencil.dev).',
      '- First point\n- Second point\n  - Nested point',
      '- [ ] Open task\n- [x] Done task',
      '> A quoted note.',
      `\`\`\`ts\nconst value = ${section}\n\`\`\``
    ].join('\n\n')
  )
  return ['# Spec', ...body].join('\n\n') + '\n'
}

const MARKDOWN = specMarkdown(50)

async function drawn() {
  const graph = new SceneGraph()
  const spec = createSpecNode(graph, graph.getPages()[0].id)
  await renderSpecMarkdown(graph, spec.id, MARKDOWN)
  return { graph, spec }
}

const placed = await drawn()
computeAllLayouts(placed.graph)

group('a spec of 50 sections (301 blocks)', () => {
  bench('parse', async () => {
    await parseSpecBlocks(MARKDOWN)
  })
  bench('parse and draw', async () => {
    await drawn()
  })
  bench('lay out', () => {
    computeAllLayouts(placed.graph)
  })
  bench('read its Markdown', async () => {
    await readSpecMarkdown(placed.graph, placed.spec)
  })
})

await run()
