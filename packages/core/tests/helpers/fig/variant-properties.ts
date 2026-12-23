import { FigmaAPI, type FigmaInstanceNode } from '@open-pencil/core/figma-api'
import { parseFigBuffer } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import {
  claimSlotContent,
  instanceSlotFrames,
  ownsSlotContent,
  resetSlotContent,
  slotScope
} from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

import { definitionsOf, guidOf, type SavedCopy } from './component-sets'

export const asInstance = (graph: SceneGraph, id: string) =>
  new FigmaAPI(graph).wrapNode(id) as FigmaInstanceNode

export function named(graph: SceneGraph, name: string) {
  return expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === name),
    name
  )
}

export const recordsOf = (bytes: Uint8Array) => parseFigBuffer(bytes.slice().buffer).nodeChanges

export const recordNamed = (records: NodeChange[], name: string) =>
  expectDefined(
    records.find((record) => record.name === name),
    name
  )

export const copiesOf = (record: NodeChange) => (record.componentPropDefs ?? []) as SavedCopy[]

const LAMP = {
  glow: 'lamp:glow',
  caption: 'lamp:caption',
  bulb: 'lamp:bulb',
  shade: 'lamp:shade',
  mode: 'lamp:mode'
}

function slotScopeOf(graph: SceneGraph, instanceId: string) {
  const [frame] = instanceSlotFrames(graph, expectDefined(graph.getNode(instanceId), instanceId))
  const scope = slotScope(graph, frame.id)
  if (scope.kind !== 'slot') {
    throw new Error('Expected the instance to have a slot')
  }
  return scope
}

export function lampDocument(): SceneGraph {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const [round, long] = ['Round', 'Long'].map((name) => {
    const component = graph.createNode('COMPONENT', page, { name })
    graph.createNode('RECTANGLE', component.id, { name: `${name} glass` })
    return component
  })
  const set = graph.createNode('COMPONENT_SET', page, {
    name: 'Lamp',
    componentPropertyDefinitions: [
      { id: LAMP.glow, name: 'Glow', type: 'BOOLEAN', defaultValue: 'true' },
      { id: LAMP.caption, name: 'Caption', type: 'TEXT', defaultValue: 'Lamp' },
      { id: LAMP.bulb, name: 'Bulb', type: 'INSTANCE_SWAP', defaultValue: round.id },
      { id: LAMP.shade, name: 'Shade', type: 'SLOT', defaultValue: '' },
      { id: LAMP.mode, name: 'Mode', type: 'VARIANT', defaultValue: 'Bright' }
    ]
  })
  for (const Mode of ['Bright', 'Dim']) {
    const variant = graph.createNode('COMPONENT', set.id, {
      name: `Mode=${Mode}`,
      componentPropertyValues: { Mode }
    })
    graph.createNode('RECTANGLE', variant.id, {
      name: `${Mode} glow`,
      componentPropertyReferences: [{ propertyId: LAMP.glow, field: 'VISIBLE' }]
    })
    graph.createNode('TEXT', variant.id, {
      name: `${Mode} caption`,
      text: 'Lamp',
      componentPropertyReferences: [{ propertyId: LAMP.caption, field: 'TEXT' }]
    })
    const bulb = expectDefined(
      graph.createInstance(round.id, variant.id, { name: `${Mode} bulb` }),
      'bulb'
    )
    graph.updateNode(bulb.id, {
      componentPropertyReferences: [
        { propertyId: LAMP.bulb, field: 'INSTANCE_SWAP' },
        { propertyId: LAMP.glow, field: 'VISIBLE' }
      ]
    })
    const shade = graph.createNode('FRAME', variant.id, {
      name: `${Mode} shade`,
      componentPropertyReferences: [{ propertyId: LAMP.shade, field: 'SLOT_CONTENT' }]
    })
    graph.createNode('RECTANGLE', shade.id, { name: 'Default shade' })
  }
  const placements = { Desk: page, Hall: graph.addPage('Rooms').id }
  for (const [name, parentId] of Object.entries(placements)) {
    const placed = expectDefined(graph.createInstance(set.childIds[1], parentId, { name }), name)
    asInstance(graph, placed.id).setProperties({
      [`Glow#${LAMP.glow}`]: false,
      [`Caption#${LAMP.caption}`]: name,
      [`Bulb#${LAMP.bulb}`]: long.id
    })
    const scope = slotScopeOf(graph, placed.id)
    claimSlotContent(graph, scope)
    for (const id of scope.frame.childIds) {
      graph.deleteNode(id)
    }
    graph.createNode('RECTANGLE', scope.frame.id, { name: `${name} shade` })
  }
  return graph
}

function lampShown(graph: SceneGraph, instanceId: string) {
  const [glow, caption, bulb, shade] = graph.getChildren(instanceId)
  return {
    glow: glow.visible,
    caption: caption.text,
    bulb: { visible: bulb.visible, main: graph.getNode(bulb.componentId ?? '')?.name },
    shade: graph.getChildren(shade.id).map((node) => node.name)
  }
}

export function lampSwitched(graph: SceneGraph, name: string) {
  const { id } = named(graph, name)
  const before = lampShown(graph, id)
  const instance = asInstance(graph, id)
  const keys = Object.keys(instance.componentProperties)
  const keyOf = (property: string) =>
    expectDefined(
      keys.find((key) => key.startsWith(`${property}#`)),
      property
    )
  instance.setProperties({
    [keyOf('Glow')]: true,
    [keyOf('Caption')]: 'Other',
    [keyOf('Bulb')]: named(graph, 'Round').id
  })
  const scope = slotScopeOf(graph, id)
  const ownsShade = ownsSlotContent(graph, scope.frame)
  resetSlotContent(graph, scope)
  return { before, ownsShade, after: lampShown(graph, id) }
}

export const workingLamp = (name: string) => ({
  before: {
    glow: false,
    caption: name,
    bulb: { visible: false, main: 'Long' },
    shade: [`${name} shade`]
  },
  ownsShade: true,
  after: {
    glow: true,
    caption: 'Other',
    bulb: { visible: true, main: 'Round' },
    shade: ['Default shade']
  }
})

interface SavedParameter {
  variableField?: string
  variableData?: { value?: { propRefValue?: { defId?: unknown } } }
}

export function referencedGuids(record: NodeChange): (string | null)[] {
  const refs = (record.componentPropRefs ?? []) as { defID?: unknown }[]
  const parameters = (record.parameterConsumptionMap?.entries ?? []) as SavedParameter[]
  return [
    ...refs.map(({ defID }) => guidOf(defID)),
    ...parameters.flatMap(({ variableData }) => {
      const defId = variableData?.value?.propRefValue?.defId
      return defId ? [guidOf(defId)] : []
    })
  ]
}

export const assignedGuids = (record: NodeChange) =>
  ((record.componentPropAssignments ?? []) as { defID?: unknown }[]).map(({ defID }) =>
    guidOf(defID)
  )

export function lampNames(records: NodeChange[]) {
  const variant = recordNamed(records, 'Mode=Dim')
  const ofSet = new Map(
    definitionsOf(recordNamed(records, 'Lamp')).map(({ id, name }) => [guidOf(id), name])
  )
  const own = copiesOf(variant).map((copy, index) => ({
    guid: guidOf(copy.id),
    name: copy.parentPropDefId
      ? ofSet.get(guidOf(copy.parentPropDefId))
      : definitionsOf(variant)[index].name
  }))
  const nameOf = (guid: string | null) =>
    own.find((property) => property.guid === guid)?.name ?? `undefined here: ${guid}`
  const layerNames = (name: string) => referencedGuids(recordNamed(records, name)).map(nameOf)
  const assignedNames = (name: string) =>
    assignedGuids(recordNamed(records, name)).map(nameOf).toSorted()
  return {
    sharedWithSet: own.filter(({ guid }) => ofSet.has(guid)),
    glow: layerNames('Dim glow'),
    caption: layerNames('Dim caption'),
    bulb: layerNames('Dim bulb'),
    shade: layerNames('Dim shade'),
    desk: assignedNames('Desk'),
    hall: assignedNames('Hall')
  }
}

export const LAMP_NAMES = {
  sharedWithSet: [],
  glow: ['Glow', 'Glow'],
  caption: ['Caption', 'Caption'],
  bulb: ['Bulb', 'Glow', 'Bulb', 'Glow'],
  shade: ['Shade'],
  desk: ['Bulb', 'Caption', 'Glow', 'Shade'],
  hall: ['Bulb', 'Caption', 'Glow', 'Shade']
}
