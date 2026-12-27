import { expect, spyOn, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import {
  FONT_POLICIES,
  applyExportFontPolicy,
  exportFontRoots,
  reportFontStatus
} from '#cli/commands/export/font-policy'

function graphWithMissingFont(): { graph: SceneGraph; pageId: string } {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  graph.createNode('TEXT', page.id, {
    text: 'Hello',
    fontFamily: 'Definitely Missing Font',
    fontWeight: 400
  })
  return { graph, pageId: page.id }
}

test('font policy roots match node, page, and document export scopes', () => {
  expect(exportFontRoots('node', 'page', ['page', 'page-2'], true)).toEqual(['node'])
  expect(exportFontRoots(undefined, 'page', ['page', 'page-2'], false)).toEqual(['page'])
  expect(exportFontRoots(undefined, 'page', ['page', 'page-2'], true)).toEqual(['page', 'page-2'])
})

test('font policy values stay bounded', () => {
  expect([...FONT_POLICIES].sort()).toEqual(['allow', 'strict', 'warn'])
})

test('allow policy skips font preparation', async () => {
  const { graph, pageId } = graphWithMissingFont()
  await expect(applyExportFontPolicy(graph, [pageId], 'PNG', 'allow')).resolves.toBeUndefined()
})

test('strict policy passes faces that still draw from their saved glyphs', () => {
  const exit = spyOn(process, 'exit').mockImplementation(() => {
    throw new Error('exited')
  })
  const warn = spyOn(console, 'error').mockImplementation(() => undefined)
  const face = {
    family: 'Acme Condensed',
    style: 'Regular',
    name: 'Regular',
    status: 'saved-glyphs' as const,
    source: null,
    substituteFamily: 'Inter',
    reason: null,
    nodeIds: ['1:1'],
    nodeNames: ['Label']
  }
  try {
    reportFontStatus({ faithful: false, faces: [face], issues: [face] }, 'strict')
    reportFontStatus({ faithful: false, faces: [face], issues: [face] }, 'warn')
    expect(exit).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()

    const substituted = { ...face, status: 'substituted' as const }
    expect(() =>
      reportFontStatus({ faithful: false, faces: [substituted], issues: [substituted] }, 'strict')
    ).toThrow('exited')
  } finally {
    exit.mockRestore()
    warn.mockRestore()
  }
})
