import { archiveOfRecords } from '#core-tests/helpers/fig/archive'

import { createEditor, type Editor } from '@open-pencil/core'
import { exportFigFile, parseFigFile, populateAllFigPages } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { guid } from '@open-pencil/test-support/fig/guid'
import { childOf, pageRecords } from '@open-pencil/test-support/fig/page'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'

export const LIBRARY_ICON = guid(1, 99)
export const INSIDE_ICON = guid(7, 99)

export const box = (width: number, height: number) => ({
  size: { x: width, y: height },
  transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
})

export const iconData = { symbolID: LIBRARY_ICON }
/** At twice its size, dimmed itself and with a layer the file lacks hidden inside it. */
const adjustedIconData = {
  symbolID: LIBRARY_ICON,
  uniformScaleFactor: 2,
  symbolOverrides: [
    { guidPath: { guids: [LIBRARY_ICON] }, opacity: 0.5 },
    { guidPath: { guids: [INSIDE_ICON] }, visible: false }
  ]
}
export const adjustedIconLabel = [
  { defID: guid(8, 99), value: { textValue: { characters: 'New' } } }
]
export const adjustedIconGeometry = [{ guidPath: { guids: [INSIDE_ICON] }, size: { x: 3, y: 5 } }]

/** The Badge component holds two instances of a library's icon the file lacks; the page a third. */
export const records = [
  ...pageRecords(),
  { guid: guid(10), type: 'SYMBOL', name: 'Badge', ...box(80, 40), ...childOf(1, '!') },
  {
    guid: guid(11),
    type: 'INSTANCE',
    name: 'Icon',
    symbolData: iconData,
    ...box(16, 16),
    ...childOf(10, '!')
  },
  {
    guid: guid(12),
    type: 'INSTANCE',
    name: 'Adjusted icon',
    symbolData: adjustedIconData,
    componentPropAssignments: adjustedIconLabel,
    derivedSymbolData: adjustedIconGeometry,
    ...box(32, 32),
    ...childOf(10, '"')
  },
  {
    guid: guid(20),
    type: 'INSTANCE',
    name: 'Placed badge',
    symbolData: { symbolID: guid(10) },
    ...box(80, 40),
    ...childOf(1, '"')
  },
  {
    guid: guid(30),
    type: 'INSTANCE',
    name: 'Page icon',
    symbolData: { symbolID: LIBRARY_ICON, uniformScaleFactor: 2 },
    ...box(32, 32),
    ...childOf(1, '#')
  },
  { guid: guid(31), type: 'SYMBOL', name: 'Star', ...box(16, 16), ...childOf(1, '$') }
] as NodeChange[]

const editors: Editor[] = []

export function editorOf(graph: SceneGraph): Editor {
  const editor = createEditor({ graph })
  editors.push(editor)
  return editor
}

export function disposeEditors(): void {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
}

export async function opened(
  source: NodeChange[] = records,
  blobs: Uint8Array[] = []
): Promise<Editor> {
  const graph = await parseFigFile(archiveOfRecords(source, blobs))
  populateAllFigPages(graph)
  return editorOf(graph)
}

export async function pasteInto(target: Editor, source: Editor, name: string): Promise<void> {
  source.select([layer(source.graph, name).id])
  const { snapshot } = await source.prepareCopy()
  if (!snapshot) {
    throw new Error('No snapshot')
  }
  target.select([])
  await target.pasteSnapshot(snapshot)
}

export function layer(graph: SceneGraph, name: string, within = graph.rootId): SceneNode {
  const found = graph.flattenTree(within).find(({ node }) => node.name === name)
  if (!found) {
    throw new Error(`No layer ${name}`)
  }
  return found.node
}

/** The document's records with no archive to copy them from, so every one is written anew. */
export async function written(graph: SceneGraph): Promise<NodeChange[]> {
  releaseFigArchive(graph)
  const star = graph.flattenTree(graph.rootId).find(({ node }) => node.name === 'Star')
  if (star) {
    graph.updateNode(star.node.id, { opacity: 0.9 })
  }
  return parseFigBuffer((await exportFigFile(graph)).slice().buffer).nodeChanges
}

export function record(changes: readonly NodeChange[], name: string): NodeChange {
  const found = changes.find((change) => change.name === name)
  if (!found) {
    throw new Error(`No record ${name}`)
  }
  return found
}

export const componentsNamed = (changes: readonly NodeChange[], name: string) =>
  changes.filter((change) => change.name === name).map((change) => change.symbolData?.symbolID)
