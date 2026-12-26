import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  appliesRecordedValue,
  INSTANCE_FOLLOWED_FIELDS,
  INSTANCE_OVERRIDE_FIELDS,
  INSTANCE_SYNC_FIELDS,
  INSTANCE_SYNC_PROPS,
  instanceFieldOwner,
  overrideClaim,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import {
  assignmentOverrideField,
  bindingOverrideField,
  variableModeOverrideField
} from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

describe('the instance field registry', () => {
  test('splits the fields copies take into overridable and followed ones', () => {
    expect(INSTANCE_SYNC_FIELDS.toSorted()).toEqual(
      [...INSTANCE_OVERRIDE_FIELDS, ...INSTANCE_FOLLOWED_FIELDS].toSorted()
    )
    expect(
      INSTANCE_OVERRIDE_FIELDS.filter((field) => INSTANCE_FOLLOWED_FIELDS.includes(field))
    ).toEqual([])
    expect(INSTANCE_SYNC_PROPS.every((field) => INSTANCE_OVERRIDE_FIELDS.includes(field))).toBe(
      true
    )
    // An instance takes neither its name nor its text from its component.
    expect(INSTANCE_SYNC_PROPS).not.toContain('name')
    expect(INSTANCE_SYNC_PROPS).not.toContain('text')
    expect(INSTANCE_FOLLOWED_FIELDS).toContain('x')
  })

  test('says which recorded values copies show and which fields go with another', () => {
    expect(appliesRecordedValue('fills')).toBe(true)
    expect(appliesRecordedValue('width')).toBe(false)
    expect(appliesRecordedValue('boundVariables')).toBe(false)
    expect(appliesRecordedValue('x')).toBe(false)
    expect(instanceFieldOwner('styleRuns')).toBe('text')
    expect(instanceFieldOwner('fillStyleId')).toBe('fills')
  })

  test('reads what a prefixed override field claims', () => {
    expect(overrideClaim('fills')).toEqual({ kind: 'field', field: 'fills' })
    expect(overrideClaim(bindingOverrideField('opacity'))).toEqual({
      kind: 'binding',
      field: 'opacity'
    })
    expect(overrideClaim(variableModeOverrideField('theme'))).toEqual({
      kind: 'mode',
      collection: 'theme'
    })
    expect(overrideClaim(assignmentOverrideField('label'))).toEqual({
      kind: 'assignment',
      property: 'label'
    })
    expect(overrideClaim('componentId')).toEqual({ kind: 'swap' })
    expect(overrideClaim('id')).toBeUndefined()
  })

  // Figma claims the face with the family in `fontName`, so a copy follows its layer's face.
  test('gives copies the face their layer changes to', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id)
    const label = graph.createNode('TEXT', component.id, {
      text: 'A',
      fontWeight: 600,
      fontStyle: 'Semi Bold'
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id))
    graph.updateNode(label.id, { fontWeight: 700, fontStyle: 'Heavy' })
    graph.syncInstances(component.id)
    const [copy] = graph.getChildren(instance.id)
    expect([copy.fontWeight, copy.fontStyle]).toEqual([700, 'Heavy'])
  })

  // Builds before the face was synced recorded only the family, weight, or slant a copy changed.
  test('keeps the face of a copy whose instance overrides only its weight', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id)
    const label = graph.createNode('TEXT', component.id, {
      text: 'A',
      fontWeight: 400,
      fontStyle: 'Regular'
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id))
    const [copy] = graph.getChildren(instance.id)
    graph.updateNode(copy.id, { fontWeight: 700, fontStyle: 'Bold' })
    recordInstanceOverride(graph, copy.id, ['fontWeight'])
    graph.updateNode(label.id, { opacity: 0.5 })
    graph.syncInstances(component.id)
    expect([copy.opacity, copy.fontWeight, copy.fontStyle]).toEqual([0.5, 700, 'Bold'])
  })
})
