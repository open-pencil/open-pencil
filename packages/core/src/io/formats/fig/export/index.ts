import {
  assertOpenableRecords,
  bytesStream,
  figCheckpointRecords,
  readStreamBytes,
  renameFigArchive,
  streamFigArchive,
  type FigUnreadVariable
} from '@open-pencil/fig'
import {
  nameImagesForFigma,
  placeKeyframeTracks,
  placeSlotContent,
  type FigNodeChangeExportRuntime,
  sceneNodeToKiwi
} from '@open-pencil/fig/node-change'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { readComments } from '@open-pencil/scene-graph/comments'
import { mainComponentsInInstances, unusedKeptComponents } from '@open-pencil/scene-graph/instances'
import { fractionalPosition } from '@open-pencil/scene-graph/order-keys'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { appendAll } from '@open-pencil/std/arrays'

import { figCompressionLevel } from '#core/io/formats/fig/compression'
import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'
import { requestOriginalArchive } from '#core/kiwi/fig/population/client'
import { figArchive } from '#core/kiwi/fig/session/archive/access'
import {
  hasPendingReaderPages,
  populateFigInternalPages,
  populateReaderExport,
  readerCheckpoint
} from '#core/kiwi/fig/session/document-state'

import { compressFigCanvas } from './compress'
import { withoutComponentsInInstances } from './instance-components'
import { archiveImagesNamedForFigma, writePatchedFigFile } from './patch'
import { withFigExportRuntime } from './runtime'
import { exportSchema } from './schema'
import {
  figExportRecordOptions,
  type FigExportSetup,
  figFileExtras,
  type FigFileExtrasOptions,
  type KiwiNodeChange,
  prepareFigExport
} from './setup'
import { savedSlotContentFor } from './slot-content'
import { appendVariableNodeChanges, sequentialPositions, assignSharedStyleGuids } from './variables'

type InternalResourceContext = FigExportSetup & {
  nodeChanges: KiwiNodeChange[]
  /** Variable records of the opened file the document never read, written back as they are. */
  unreadVariables: readonly FigUnreadVariable[]
}

/**
 * Children already written under a canvas. Shared styles, variables and the canvas's own
 * layers all append to the internal canvas from separate passes, so each continues this
 * count rather than numbering from zero and handing siblings the same order key.
 */
function countCanvasChildren(changes: readonly NodeChange[], canvas: GUID): number {
  let count = 0
  for (const change of changes) {
    const parent = change.parentIndex?.guid
    if (parent?.sessionID === canvas.sessionID && parent.localID === canvas.localID) count++
  }
  return count
}

function appendInternalResources(context: InternalResourceContext): void {
  const { graph, internalCanvasGuid, nodeChanges } = context
  if (!internalCanvasGuid) return
  const written = countCanvasChildren(nodeChanges, internalCanvasGuid)
  const sharedStyleNodes = [...graph.nodes.values()].filter((node) => node.sharedStyleType !== null)
  assignSharedStyleGuids(
    sharedStyleNodes,
    context.localIdCounter,
    context.nodeIdToGuid,
    context.assignedGuidValues
  )
  for (let index = 0; index < sharedStyleNodes.length; index++) {
    appendAll(
      nodeChanges,
      sceneNodeToKiwi(
        sharedStyleNodes[index],
        internalCanvasGuid,
        written + index,
        context.localIdCounter,
        graph,
        context.blobs,
        {
          nodeIdToGuid: context.nodeIdToGuid,
          fontDigestMap: context.fontDigestMap,
          varIdToGuid: context.varIdToGuid,
          assignedGuidValues: context.assignedGuidValues,
          componentPropertyDefinitionsById: context.componentPropertyDefinitionsById,
          modeIdToGuid: context.modeIdToGuid,
          propertyIdToGuid: context.propertyIdToGuid,
          propertyCopyGuids: context.propertyCopyGuids,
          gridTrackIds: context.gridTrackIds,
          pluginDataOverrides: context.pluginDataOverrides,
          runtime: context.runtime
        }
      )
    )
  }
  if (graph.variableCollections.size > 0 || context.unreadVariables.length > 0) {
    appendVariableNodeChanges(
      graph,
      nodeChanges,
      internalCanvasGuid,
      context.varIdToGuid,
      context.modeIdToGuid,
      sequentialPositions(written + sharedStyleNodes.length),
      context.unreadVariables
    )
  }
}

/**
 * `sourceGraph` as a `.fig`, written as the stream's reader asks for it. A document opened from an
 * archive and left unchanged is that archive, with only its `meta.json` renamed when
 * `documentName` differs from the name it records; a changed one is that archive with its changed
 * records patched in. The document data is encoded and compressed before this returns, and the
 * images and videos then pass through as views, so the archive is never held whole. An archive
 * whose records repeat a GUID is written without the repeats.
 */
export async function exportFigFileStream(
  sourceGraph: SceneGraph,
  options: FigFileExtrasOptions = {}
): Promise<ReadableStream<Uint8Array>> {
  // An archive whose images Figma cannot read is written whole rather than reused.
  const reuseArchive = await archiveImagesNamedForFigma(sourceGraph)
  // The document's comments may be in the opened archive, and this write leaves them out.
  const dropsComments = !!options.withoutComments && readComments(sourceGraph).length > 0
  // A read that left out an instance whose component would contain itself changed the document,
  // and the archive still holds that instance.
  const repairedLoops = (readerCheckpoint(sourceGraph)?.droppedRecordIds?.length ?? 0) > 0
  const repeatsRecords = (await figArchive(sourceGraph)?.info())?.repeatsRecords === true
  const originalArchive =
    reuseArchive && !dropsComments && !repairedLoops && !repeatsRecords
      ? await requestOriginalArchive(sourceGraph)
      : null
  if (originalArchive) {
    const reused = options.documentName
      ? renameFigArchive(originalArchive, options.documentName)
      : bytesStream(originalArchive)
    if (reused) return reused
  }
  // A layer a Shader effect draws is written with its frame standing in for it, and a patch keeps
  // the archive's records of the frames written last time, so such a document is written whole.
  const componentsLeaveInstances = mainComponentsInInstances(sourceGraph).length > 0
  const patches = reuseArchive && !hasShaderEffects(sourceGraph) && !componentsLeaveInstances
  return withFigExportRuntime(
    sourceGraph,
    options.ck,
    async (runtime) =>
      (patches ? await writePatchedFigFile(sourceGraph, runtime, options) : null) ??
      writeFigFile(sourceGraph, runtime, options)
  )
}

function hasShaderEffects(graph: SceneGraph): boolean {
  for (const node of graph.nodes.values())
    if (node.effects.some((effect) => effect.type === 'SHADER' && effect.shader)) return true
  return false
}

/** `exportFigFileStream` read into one buffer, for callers that need the whole file. */
export async function exportFigFile(
  sourceGraph: SceneGraph,
  options: FigFileExtrasOptions = {}
): Promise<Uint8Array> {
  return readStreamBytes(await exportFigFileStream(sourceGraph, options))
}

async function writeFigFile(
  sourceGraph: SceneGraph,
  runtime: FigNodeChangeExportRuntime,
  options: FigFileExtrasOptions
): Promise<ReadableStream<Uint8Array>> {
  await initCodec()
  populateFigInternalPages(sourceGraph)
  // The export reads the document itself and writes nothing to it. Only pages still in the
  // archive need a copy, which they load into instead of the document.
  let graph = sourceGraph
  let checkpoint = readerCheckpoint(sourceGraph)
  if (hasPendingReaderPages(sourceGraph)) {
    graph = cloneSceneGraphForFigExport(sourceGraph)
    checkpoint = populateReaderExport(sourceGraph, graph) ?? checkpoint
  }
  graph = withoutComponentsInInstances(graph)
  const archived = await figArchive(sourceGraph)?.info()
  const setup = await prepareFigExport(graph, runtime, {
    withoutComments: options.withoutComments,
    // Records read from the file keep their GUIDs, slot content among them, and new ones start
    // past every GUID the file holds.
    recordOwners: checkpoint && figCheckpointRecords(checkpoint),
    nextLocalId: archived?.nextLocalId,
    archiveRecordIds: archived?.slotContent.records.flatMap(({ guid }) =>
      guid ? [guidToString(guid)] : []
    ),
    unreadVariables: archived?.unreadVariables
  })
  const { compiled, schemaDeflated } = exportSchema(graph)
  const { canvasEntries, internalCanvasGuid, localIdCounter, blobs } = setup
  const nodeChanges: KiwiNodeChange[] = [setup.documentNc]
  for (const entry of canvasEntries) nodeChanges.push(entry.canvasNc)

  appendInternalResources({
    ...setup,
    nodeChanges,
    unreadVariables: archived?.unreadVariables ?? []
  })

  const orderedCanvasEntries = [
    ...canvasEntries.filter((entry) => entry.page.internalOnly),
    ...canvasEntries.filter((entry) => !entry.page.internalOnly)
  ]
  const slotContentRecords: KiwiNodeChange[] = []
  const keyframeRecords: KiwiNodeChange[] = []
  const recordOptions = { ...figExportRecordOptions(setup), slotContentRecords, keyframeRecords }
  const unusedComponents = unusedKeptComponents(graph)
  for (const { page, canvasGuid } of orderedCanvasEntries) {
    const children = graph
      .getChildren(page.id)
      .filter(
        (child) =>
          !child.internalOnly && child.sharedStyleType === null && !unusedComponents.has(child.id)
      )
    const base = countCanvasChildren(nodeChanges, canvasGuid)
    for (let i = 0; i < children.length; i++) {
      appendAll(
        nodeChanges,
        sceneNodeToKiwi(
          children[i],
          canvasGuid,
          base + i,
          localIdCounter,
          graph,
          blobs,
          recordOptions
        )
      )
    }
  }
  if (internalCanvasGuid) {
    const first = countCanvasChildren(nodeChanges, internalCanvasGuid)
    placeSlotContent(slotContentRecords, internalCanvasGuid, first, fractionalPosition)
    appendAll(nodeChanges, slotContentRecords)
    let next = first + slotContentRecords.filter((record) => record.isSlotContent).length
    const saved = savedSlotContentFor(
      nodeChanges,
      archived?.slotContent ?? { records: [], blobs: [] },
      internalCanvasGuid,
      () => fractionalPosition(next++),
      blobs
    )
    appendAll(nodeChanges, saved)
    placeKeyframeTracks(
      keyframeRecords,
      internalCanvasGuid,
      countCanvasChildren(nodeChanges, internalCanvasGuid),
      fractionalPosition
    )
    appendAll(nodeChanges, keyframeRecords)
  }

  assertOpenableRecords(nodeChanges)

  const msg: Record<string, unknown> = {
    type: 'NODE_CHANGES',
    sessionID: 0,
    ackID: 0,
    nodeChanges
  }

  if (blobs.blobs.length > 0) {
    msg.blobs = blobs.blobs.map((bytes) => ({ bytes }))
  }

  const images = new Map(graph.images)
  const imageNames = nameImagesForFigma(nodeChanges, images)
  const kiwiData = compiled.encodeMessage(msg)
  const extras = await figFileExtras(graph, images, imageNames, options)

  const canvasFig = await compressFigCanvas({
    schemaDeflated,
    kiwiData,
    figKiwiVersion: graph.figKiwiVersion ?? undefined,
    compressionLevel: figCompressionLevel(sourceGraph),
    kind: graph.documentKind
  })
  return streamFigArchive({
    canvasFig,
    thumbnailPNG: extras.thumbnailPNG,
    metaJSON: extras.metaJSON,
    images: extras.images,
    videos: graph.videos
  })
}

export type { FigFileExtrasOptions }
