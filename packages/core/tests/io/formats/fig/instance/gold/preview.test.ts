import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { materializeFigArchive, parseFigBuffer } from '@open-pencil/fig'
import { interpretInstance, type InstanceOccurrence } from '@open-pencil/fig/instance-overrides'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { registerTestFont } from '@open-pencil/test-support/fonts/bundled'
import { readFixtureArrayBuffer } from '@open-pencil/test-support/paths'
beforeAll(async () => {
  await initCodec()
  await registerTestFont()
  await new FigmaAPI(new SceneGraph()).loadFontAsync({ family: 'Inter', style: 'Medium' })
})

function named(node: InstanceOccurrence, name: string): InstanceOccurrence {
  const child = node.children.find((candidate) => candidate.properties.name === name)
  if (!child) throw new Error(`Missing ${name} under ${node.properties.name}`)
  return child
}

// Expectations captured from gold-preview in Figma, input 1:3503.
// Exercise the original archive: no pre-resolved SceneGraph or legacy replay.
test('Gold Preview input resolves badge visibility and distinct avatar swaps like Figma', async () => {
  const bytes = readFixtureArrayBuffer('gold-preview.fig')
  const { nodeChanges } = parseFigBuffer(bytes)
  const diagnostics: unknown[] = []
  const input = interpretInstance(nodeChanges, '1:3503', {
    derivedBounds: true,
    onUnresolvedProperty: (diagnostic) => diagnostics.push(diagnostic)
  })
  const frame = named(named(input, '_input'), 'Input')
  expect(frame.properties.size?.x).toBeCloseTo(375.7498169, 5)
  expect(frame.properties.size?.y).toBeCloseTo(39.3802605, 5)
  const placeholder = named(named(named(frame, 'Content'), 'Placeholder'), 'Placeholder')
  expect(placeholder.properties.fontSize).toBeCloseTo(12.471817970275879, 6)
  expect(placeholder.properties.lineHeight).toEqual({ value: 17.816883087158203, units: 'PIXELS' })
  const tags = named(named(frame, 'Content'), 'Tags')
  const badges = tags.children.filter((node) => node.properties.name === 'Badge')
  expect(badges).toHaveLength(3)
  expect(badges.map((badge) => badge.mainComponentId)).toEqual(['1:935', '1:935', '1:935'])
  const content = badges.map((badge) => named(badge, '_badge-and-tag'))
  expect(content.map((node) => named(node, 'Avatar').mainComponentId)).toEqual([
    '1:726',
    '1:1759',
    '1:1761'
  ])
  for (const node of content) {
    expect(named(node, 'Avatar').properties.visible).toBe(true)
    expect(named(node, 'home').properties.visible).toBe(false)
    expect(named(node, 'chevron-right').properties.visible).toBe(false)
    expect(named(node, 'Close-Icon').properties.visible).toBe(true)
  }
  expect(named(named(frame, 'Leading'), 'Avatar').properties.visible).toBe(false)
  expect(named(named(frame, 'Trailing'), 'Avatar').properties.visible).toBe(false)
  expect(
    named(frame, 'Trailing').children.some((node) => node.properties.name === 'chevron-down')
  ).toBe(true)
  expect(diagnostics).toEqual([])

  // The same instance as the reader builds it, edited as the app edits it.
  const { graph } = materializeFigArchive(readFixtureArrayBuffer('gold-preview.fig'))
  const layer = (id: string) => expectDefined(graph.getNode(id))
  const below = (node: SceneNode, ...path: string[]) =>
    path.reduce(
      (parent, name) =>
        expectDefined(graph.getChildren(parent.id).find((child) => child.name === name)),
      node
    )
  const root = layer('1:3503')
  const layers = () => graph.flattenTree(root.id).map(({ node }) => node)
  const shown = graph
    .getChildren(below(root, '_input', 'Input', 'Content', 'Tags').id)
    .filter((node) => node.name === 'Badge')
    .map((badge) => below(badge, '_badge-and-tag'))
  const labels = shown.map((node) => below(node, 'Placeholder', 'Placeholder'))
  const api = new FigmaAPI(graph)
  api.wrapNode(labels[0].id).characters = 'Edited badge'
  expect(labels.map((label) => label.text)).toEqual(['Edited badge', 'Badge', 'Badge'])

  const badgeComponent = layer('1:935')
  const sourceLabel = below(badgeComponent, '_badge-and-tag', 'Placeholder', 'Placeholder')
  api.wrapNode(sourceLabel.id).characters = 'Updated component'
  const beforeChildren = layers().map((node) => [node.id, [...node.childIds]])
  const avatarIds = shown.map((node) => below(node, 'Avatar').componentId)
  expect(avatarIds).toEqual(['1:726', '1:1759', '1:1761'])
  graph.syncInstances(badgeComponent.id)
  // Figma reports characters overrides on source badges 1:1820/1:1821/1:1822.
  // These are inherited explicit overrides, not unoverridden component defaults.
  expect(labels.map((label) => layer(label.id).text)).toEqual(['Edited badge', 'Badge', 'Badge'])
  expect(layers().map((node) => [node.id, node.childIds])).toEqual(beforeChildren)
  expect(shown.map((node) => below(node, 'Avatar').componentId)).toEqual(avatarIds)
  graph.updateNode(root.id, { name: 'Gold input acceptance' })
  const exported = await exportFigFile(graph)
  const restored = await parseFigFile(exported.buffer as ArrayBuffer)
  const restoredInput = [...restored.getAllNodes()].find(
    (node) => node.type === 'INSTANCE' && node.name === 'Gold input acceptance'
  )
  if (!restoredInput) throw new Error('Missing restored input')
  const restoredText: string[] = []
  const collectText = (id: string): void => {
    const node = restored.getNode(id)
    if (node?.type === 'TEXT') restoredText.push(node.text)
    for (const child of restored.getChildren(id)) collectText(child.id)
  }
  collectText(restoredInput.id)
  expect(restoredText.filter((text) => text === 'Edited badge')).toHaveLength(1)
  expect(restoredText.filter((text) => text === 'Badge')).toHaveLength(2)
  expect(restoredText).not.toContain('Updated component')
  const restoredByName = (id: string, name: string): string => {
    const child = restored.getChildren(id).find((node) => node.name === name)
    if (!child) throw new Error(`Missing restored ${name}`)
    return child.id
  }
  const restoredFrame = restoredByName(restoredByName(restoredInput.id, '_input'), 'Input')
  const restoredTags = restoredByName(restoredByName(restoredFrame, 'Content'), 'Tags')
  const restoredBadges = restored.getChildren(restoredTags).filter((node) => node.name === 'Badge')
  expect(restoredBadges).toHaveLength(3)
  for (const badge of restoredBadges) {
    const contentId = restoredByName(badge.id, '_badge-and-tag')
    expect(restored.getNode(restoredByName(contentId, 'home'))?.visible).toBe(false)
    expect(restored.getNode(restoredByName(contentId, 'chevron-right'))?.visible).toBe(false)
  }

  for (const node of shown) {
    expect(below(node, 'home').visible).toBe(false)
    expect(below(node, 'chevron-right').visible).toBe(false)
  }
})
