import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  createLibraryRevision,
  deserializeLibraryRevision,
  encodeStoredLibraryRevision,
  libraryRevisionId,
  readLibraryRevision,
  storedLibraryRevisionSchema,
  validateLibraryRevision
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { instanceLayerId, overriddenFields } from '@open-pencil/scene-graph/instances'
import {
  getInstanceOverride,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import { SCREEN_DEFAULTS } from '@open-pencil/scene-graph/interactions'

import formatTwoRevision from './fixtures/format-2-nested.json'

describe('stored library revisions', () => {
  test('keep values shaped like the tags they are stored with', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const icon = graph.createNode('COMPONENT', page.id, { name: 'Icon', componentKey: 'icon' })
    const button = graph.createNode('COMPONENT', page.id, {
      name: 'Button',
      componentKey: 'button'
    })
    const instance = graph.createInstance(icon.id, button.id)
    if (!instance) throw new Error('Expected the icon instance')
    const values = [{ $bytes: 'AQID' }, { $openPencilType: 'openpencil/map', entries: [] }]
    for (const [index, value] of values.entries())
      setInstanceOverride(instance.instanceOverrides, [], `pluginData/${index}`, value)

    const revision = await createLibraryRevision({ libraryId: 'design-system', name: 'DS', graph })
    const stored = v.parse(
      v.pipe(v.string(), v.parseJson(), storedLibraryRevisionSchema),
      JSON.stringify(encodeStoredLibraryRevision(revision))
    )
    const restored = [...deserializeLibraryRevision(stored).graph.getAllNodes()].find(
      (node) => node.type === 'INSTANCE'
    )
    if (!restored) throw new Error('Expected the stored instance')

    expect(
      values.map((_, index) =>
        getInstanceOverride(restored.instanceOverrides, [], `pluginData/${index}`)
      )
    ).toEqual(values)
  })

  test('pass the integrity check in the format they were published in', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    graph.createNode('COMPONENT', page.id, { name: 'Button', componentKey: 'button' })
    const revision = await createLibraryRevision({ libraryId: 'design-system', name: 'DS', graph })
    // As a build before paths published it: format 2, which its ID hashes.
    const manifest = { ...revision.manifest, schemaVersion: 2 as const }
    manifest.revisionId = await libraryRevisionId(manifest)

    const stored = v.parse(
      v.pipe(v.string(), v.parseJson(), storedLibraryRevisionSchema),
      JSON.stringify(encodeStoredLibraryRevision({ ...revision, manifest }))
    )
    const read = deserializeLibraryRevision(stored)

    expect(read.manifest.schemaVersion).toBe(2)
    expect(await validateLibraryRevision(read)).toBeUndefined()
  })

  // Published by the last build that wrote format 2: a Card holding a Button holding an Icon.
  test('read a format-2 library whose components nest instances, and name its copies', async () => {
    const stored = v.parse(storedLibraryRevisionSchema, formatTwoRevision)
    const { graph } = await readLibraryRevision(stored)
    const card = [...graph.getAllNodes()].find((node) => node.componentKey === 'card')
    const [button] = card ? graph.getChildren(card.id) : []
    const [icon] = graph.getChildren(button.id)
    expect(icon.id).toStartWith(`I${button.id};`)
    expect(graph.getNode(icon.componentId ?? '')?.componentKey).toBe('icon')
  })

  test('read layers from before they scrolled or opened over others as doing neither', async () => {
    const stored = v.parse(storedLibraryRevisionSchema, formatTwoRevision)
    const { graph } = await readLibraryRevision(stored)
    for (const node of graph.getAllNodes()) expect(node).toMatchObject(SCREEN_DEFAULTS)
  })

  test('name the copies of a revision stored before copies were named by their paths', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const button = graph.createNode('COMPONENT', page.id, {
      name: 'Button',
      componentKey: 'button'
    })
    graph.createNode('TEXT', button.id, { name: 'Label', text: 'Save' })
    const revision = await createLibraryRevision({ libraryId: 'design-system', name: 'DS', graph })
    // An instance as such a revision stored it: its copy under an id of its own, linked to the
    // layer it copies, and its overrides keyed by that id.
    const legacy = new SceneGraph()
    legacy.rootId = revision.graph.rootId
    legacy.nodes = new Map(revision.graph.nodes)
    const storedButton = [...legacy.getAllNodes()].find((node) => node.componentKey === 'button')
    const storedLabel = storedButton && legacy.getChildren(storedButton.id)[0]
    if (!storedButton || !storedLabel) throw new Error('Expected the stored button')
    const instance = legacy.createNode('INSTANCE', storedButton.parentId ?? page.id, {
      componentId: storedButton.id
    })
    const copy = legacy.createNode('TEXT', instance.id, {
      name: 'Label',
      text: 'Send',
      componentId: storedLabel.id
    })
    Reflect.set(
      instance.instanceOverrides,
      'descendants',
      new Map([[copy.id, new Map([['text', true]])]])
    )

    // Stored as JSON in format 2, which builds before paths wrote.
    const json = JSON.stringify(
      encodeStoredLibraryRevision({ ...revision, graph: legacy })
    ).replace('"schemaVersion":3', '"schemaVersion":2')
    const stored = v.parse(v.pipe(v.string(), v.parseJson(), storedLibraryRevisionSchema), json)
    expect(revision.manifest.schemaVersion).toBe(3)
    const restored = deserializeLibraryRevision(stored).graph

    const migrated = restored.getNode(instanceLayerId(instance.id, [storedLabel.id]))
    expect(migrated?.text).toBe('Send')
    expect(migrated && overriddenFields(restored, migrated).has('text')).toBe(true)
    expect(restored.getNode(copy.id)).toBeUndefined()
  })
})
