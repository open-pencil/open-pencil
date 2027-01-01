import { expect, test } from 'bun:test'

import { strFromU8, unzipSync } from 'fflate'

import { createEditor } from '@open-pencil/core'
import { IORegistry, svgFormat } from '@open-pencil/core/io'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createDocumentExportActions, type ExportTargetRequest } from '@/app/document/export/create'

test('a reload during a multi-layer export does not mix document versions', async () => {
  const editor = createEditor()
  const source = editor.graph
  const original = [
    ['Cover', 40],
    ['Back', 60]
  ] as const
  const requests: ExportTargetRequest[] = original.map(([name, width], index) => {
    const id = editor.createShape('RECTANGLE', 20 + index * 100, 30, width, 40)
    editor.updateNode(id, { name })
    return { target: { scope: 'node', nodeId: id }, formatId: 'svg' }
  })

  const reloaded = new SceneGraph()
  const page = expectDefined(reloaded.getPages()[0]).id
  for (const { target } of requests) {
    if (target.scope !== 'node') throw new Error('Expected a layer export')
    const old = expectDefined(source.getNode(target.nodeId))
    reloaded.createNodeWithId(old.id, old.type, page, {
      name: 'Reloaded ' + old.name,
      x: old.x,
      y: old.y,
      width: old.width * 2,
      height: old.height,
      fills: old.fills
    })
  }

  const started = Promise.withResolvers<true>()
  const proceed = Promise.withResolvers<true>()
  const writeSVG = expectDefined(svgFormat.exportContent)
  const io = new IORegistry([
    {
      ...svgFormat,
      async exportContent(request) {
        started.resolve(true)
        await proceed.promise
        return writeSVG(request)
      }
    }
  ])
  const downloads: Uint8Array[] = []
  const actions = createDocumentExportActions(editor, editor.state, io, (bytes) => {
    downloads.push(bytes)
  })

  try {
    const exporting = actions.exportTargets(requests)
    await started.promise
    editor.replaceGraph(reloaded)
    proceed.resolve(true)
    await exporting

    expect(downloads).toHaveLength(1)
    const exported = unzipSync(expectDefined(downloads[0]))
    expect(Object.keys(exported)).toEqual(['Cover.svg', 'Back.svg'])
    expect(strFromU8(exported['Cover.svg'])).toContain('width="40"')
    expect(strFromU8(exported['Back.svg'])).toContain('width="60"')
  } finally {
    proceed.resolve(true)
    editor.dispose()
  }
})
