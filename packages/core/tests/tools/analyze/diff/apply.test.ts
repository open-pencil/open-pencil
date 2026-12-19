import { describe, expect, test } from 'bun:test'

import { findByName, PROPERTY_CASES } from '#core-tests/helpers/property-cases'
import { pick } from 'es-toolkit'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { ALL_TOOLS } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

function tool(name: string) {
  return expectDefined(
    ALL_TOOLS.find((candidate) => candidate.name === name),
    name
  )
}

describe('apply_patch property coverage', () => {
  test.each(PROPERTY_CASES.map((testCase) => [testCase.name, testCase] as const))(
    '%s',
    async (_, testCase) => {
      const graph = new SceneGraph()
      const figma = new FigmaAPI(graph)
      const page = expectDefined(graph.getPages()[0], 'page')
      const goal = testCase.build(graph, page.id)
      const plain = testCase.build(graph, page.id)
      const target = findByName(graph, plain.rootId, plain.target)
      // The same tree with the target's properties at their defaults.
      const defaults = createDefaultNode(() => target.id, target.type)
      graph.updateNode(target.id, pick(defaults, testCase.fields))
      const expected = findByName(graph, goal.rootId, goal.target)
      expect(pick(target, testCase.fields)).not.toEqual(pick(expected, testCase.fields))

      const created = await tool('diff_nodes').execute(figma, {
        from: plain.rootId,
        to: goal.rootId
      })
      const patch = expectDefined((created as { diff?: string | null }).diff, 'patch')
      const applied = await tool('apply_patch').execute(figma, { patch })
      expect(applied).toMatchObject({ failed: 0 })

      expect(pick(findByName(graph, plain.rootId, plain.target), testCase.fields)).toEqual(
        pick(expected, testCase.fields)
      )
      expect(
        await tool('diff_nodes').execute(figma, { from: plain.rootId, to: goal.rootId })
      ).toMatchObject({ diff: null })
    }
  )
})

test('apply_patch refuses to skew or turn a layer inside an instance, and changes nothing', async () => {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const component = figma.createComponent()
  component.appendChild(figma.createRectangle())
  const copy = component.createInstance()
  const other = component.clone()
  for (const change of [{ skew: 20 }, { rotation: 20 }]) {
    const changed = expectDefined(graph.getNode(other.children[0].id), 'layer')
    graph.updateNode(changed.id, { skew: 0, rotation: 0, ...change })
    const { diff } = (await tool('diff_nodes').execute(figma, {
      from: component.id,
      to: other.id
    })) as { diff: string }
    const patch = diff.replaceAll(component.children[0].id, copy.children[0].id)
    const applied = await tool('apply_patch').execute(figma, { patch, force: true })
    expect(applied).toMatchObject({ results: [{ status: 'failed' }] })
    expect(graph.getNode(copy.children[0].id)).toMatchObject({ skew: 0, rotation: 0 })
  }
})

test('apply_patch refuses to resize a layer inside an instance, and changes nothing', async () => {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const component = figma.createComponent()
  component.appendChild(figma.createRectangle())
  const copy = component.createInstance()
  const other = component.clone()
  other.children[0].resize(30, 40)
  const { diff } = (await tool('diff_nodes').execute(figma, {
    from: component.id,
    to: other.id
  })) as { diff: string }
  const patch = diff.replaceAll(component.children[0].id, copy.children[0].id)
  const applied = await tool('apply_patch').execute(figma, { patch, force: true })
  expect(applied).toMatchObject({ results: [{ status: 'failed' }] })
  expect(graph.getNode(copy.children[0].id)).toMatchObject({ width: 100, height: 100 })
})

test('apply_patch resizes the component’s default slot content and makes the slot the instance’s', async () => {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const component = figma.createComponent()
  const slot = component.createSlot()
  slot.appendChild(figma.createRectangle())
  const instanceSlot = component.createInstance().children.find((child) => child.type === 'SLOT')
  if (!instanceSlot || !('appendChild' in instanceSlot)) throw new Error('Missing instance slot')
  const [shown] = instanceSlot.children
  const other = figma.createRectangle()
  other.resize(30, 40)
  const { diff } = (await tool('diff_nodes').execute(figma, {
    from: slot.children[0].id,
    to: other.id
  })) as { diff: string }
  const patch = diff.replaceAll(slot.children[0].id, shown.id)
  const applied = await tool('apply_patch').execute(figma, { patch, force: true })
  expect(applied).toMatchObject({ failed: 0 })
  expect(graph.getNode(shown.id)).toMatchObject({ width: 30, height: 40 })
  expect(ownsSlotContent(graph, expectDefined(graph.getNode(instanceSlot.id)))).toBe(true)
})

test('apply_patch refits the group around a layer it skews', async () => {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const square = () => {
    const rect = figma.createRectangle()
    rect.resize(100, 100)
    return figma.group([rect], figma.currentPage)
  }
  const [group, skewed] = [square(), square()]
  graph.updateNode(skewed.children[0].id, { skew: 30 })
  const { diff } = (await tool('diff_nodes').execute(figma, {
    from: group.children[0].id,
    to: skewed.children[0].id
  })) as { diff: string }

  await tool('apply_patch').execute(figma, { patch: diff })

  expect(graph.getNode(group.children[0].id)?.skew).toBe(30)
  expect(group.width).toBeCloseTo(150)
  expect(group.height).toBeCloseTo(86.6, 1)
})

test('apply_patch places two layers of a group as planned, though moving one moves the group', async () => {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const pair = () => {
    const rects = [0, 200].map((x) => {
      const rect = figma.createRectangle()
      rect.resize(100, 100)
      rect.x = x
      return rect
    })
    return figma.group(rects, figma.currentPage)
  }
  const [group, goal] = [pair(), pair()]
  const [first, second] = group.children
  for (const [index, x] of [-50, 220].entries()) graph.updateNode(goal.children[index].id, { x })
  const { diff } = (await tool('diff_nodes').execute(figma, {
    from: group.id,
    to: goal.id
  })) as { diff: string }

  expect(await tool('apply_patch').execute(figma, { patch: diff })).toMatchObject({ failed: 0 })

  expect([first.x, second.x, group.x, group.width]).toEqual([-50, 220, -50, 370])
})
