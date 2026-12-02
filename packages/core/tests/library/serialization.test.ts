import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  createLibraryRevision,
  deserializeLibraryRevision,
  encodeStoredLibraryRevision,
  serializeLibraryRevision,
  storedLibraryRevisionSchema
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { instanceLayerId, overriddenFields } from '@open-pencil/scene-graph/instances'
import {
  getInstanceOverride,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'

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

    const restored = deserializeLibraryRevision(
      serializeLibraryRevision({ manifest: revision.manifest, graph: legacy })
    ).graph

    const migrated = restored.getNode(instanceLayerId(instance.id, [storedLabel.id]))
    expect(migrated?.text).toBe('Send')
    expect(migrated && overriddenFields(restored, migrated).has('text')).toBe(true)
    expect(restored.getNode(copy.id)).toBeUndefined()
  })
})
