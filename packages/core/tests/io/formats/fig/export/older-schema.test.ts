import { beforeAll, describe, expect, test } from 'bun:test'

import { open } from '#core-tests/helpers/fig/archive'
import { deflateSync, inflateSync, unzipSync, zipSync } from 'fflate'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { getSchemaBytes, initCodec } from '@open-pencil/kiwi/fig/codec'
import { buildFigKiwi, parseFigKiwiChunks } from '@open-pencil/kiwi/fig/container'
import { decodeBinarySchema, encodeBinarySchema } from '@open-pencil/kiwi/schema-runtime'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { layerNamed } from '@open-pencil/test-support/traversal'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'

beforeAll(initCodec)

/** OpenPencil's schema without `StackJustify.SPACE_BETWEEN`, as a file saved before Figma had it. */
function olderSchema(): Uint8Array {
  const schema = decodeBinarySchema(getSchemaBytes())
  const justify = expectDefined(schema.definitions.find((d) => d.name === 'StackJustify'))
  justify.fields = justify.fields.filter((field) => field.name !== 'SPACE_BETWEEN')
  return deflateSync(encodeBinarySchema(schema))
}

/**
 * A file in the older schema holding an auto layout row whose children sit at its start. The
 * schema chunk is swapped after the write, so the writer under test never sees the older schema;
 * the records use no value it lacks, so their bytes decode the same under either.
 */
async function olderFile(): Promise<Uint8Array> {
  const graph = new SceneGraph()
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Row',
    width: 200,
    height: 40,
    layoutMode: 'HORIZONTAL'
  })
  for (const name of ['A', 'B'])
    graph.createNode('RECTANGLE', row.id, { name, width: 20, height: 20 })
  const files = unzipSync(await exportFigFile(graph))
  const canvas = expectDefined(files['canvas.fig'])
  const [, data] = expectDefined(parseFigKiwiChunks(canvas))
  const version = new DataView(canvas.buffer, canvas.byteOffset).getUint32(8, true)
  const older = buildFigKiwi(olderSchema(), data, version, (bytes) => bytes)
  return zipSync({ ...files, 'canvas.fig': older })
}

function spaceBetween(graph: SceneGraph): void {
  graph.updateNode(layerNamed(graph, 'Row').id, { primaryAxisAlign: 'SPACE_BETWEEN' })
}

/** The `StackJustify` values the schema an opened file embeds names. */
function justifyValues(graph: SceneGraph): string[] {
  const schema = decodeBinarySchema(inflateSync(expectDefined(graph.figSchemaDeflated)))
  const justify = expectDefined(schema.definitions.find((d) => d.name === 'StackJustify'))
  return justify.fields.map((field) => field.name)
}

describe('saving a file whose schema predates a value an edit sets', () => {
  test('writes the whole document with the value', async () => {
    const graph = await open(await olderFile())
    expect(justifyValues(graph)).not.toContain('SPACE_BETWEEN')
    releaseFigArchive(graph)
    spaceBetween(graph)
    const saved = await exportFigFile(graph)
    const reopened = await open(saved)
    expect(layerNamed(reopened, 'Row').primaryAxisAlign).toBe('SPACE_BETWEEN')
    expect(justifyValues(reopened)).toContain('SPACE_BETWEEN')
  })

  test('patches the edited record into the archive with the value', async () => {
    const graph = await open(await olderFile())
    expect(justifyValues(graph)).not.toContain('SPACE_BETWEEN')
    spaceBetween(graph)
    const saved = await exportFigFile(graph)
    const reopened = await open(saved)
    expect(layerNamed(reopened, 'Row').primaryAxisAlign).toBe('SPACE_BETWEEN')
    expect(justifyValues(reopened)).toContain('SPACE_BETWEEN')
  })

  test('keeps the schema of a file that lacks nothing', async () => {
    const original = new SceneGraph()
    original.createNode('FRAME', original.getPages()[0].id, { name: 'Row', width: 20, height: 20 })
    const bytes = await exportFigFile(original)
    const graph = await open(bytes)
    graph.updateNode(layerNamed(graph, 'Row').id, { name: 'Row renamed' })
    const reopened = await open(await exportFigFile(graph))
    expect(reopened.figSchemaDeflated).toEqual((await open(bytes)).figSchemaDeflated)
  })
})
