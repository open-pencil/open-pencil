import { describe, expect, test } from 'bun:test'

import { releaseUnwrittenTargets } from '#fig/node-change/interactions/release'
import { motionVariableAliases } from '#fig/node-change/interactions/variables'
import { extractInteractions } from '#fig/node-change/slides/index'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { UNSET_GUID } from '@open-pencil/kiwi/fig/guid'

const guid = (localID: number) => ({ sessionID: 5, localID })

describe('interaction records', () => {
  test('without ids are named by their place among all of a slide’s', () => {
    const transition = {
      event: { interactionType: 'ON_CLICK' },
      actions: [{ navigationType: 'NAVIGATE', transitionType: 'DISSOLVE' }]
    }
    const back = { event: { interactionType: 'ON_HOVER' }, actions: [{ connectionType: 'BACK' }] }
    const slide = { type: 'SLIDE', prototypeInteractions: [transition, back] } as NodeChange
    expect(extractInteractions(slide)).toEqual([
      { id: '#1', trigger: { type: 'ON_HOVER' }, actions: [{ type: 'BACK' }] }
    ])
  })

  test('let go of layers not written, whatever their action does', () => {
    const unknown = (target: number) => ({
      connectionType: 'INTERNAL_NODE',
      transitionType: 'SOMETHING_NEW',
      transitionNodeID: guid(target)
    })
    const record = {
      guid: guid(1),
      prototypeInteractions: [{ actions: [unknown(1), unknown(2)] }]
    } as NodeChange
    releaseUnwrittenTargets([record])
    const { transitionNodeID: _, ...released } = unknown(2)
    expect(record.prototypeInteractions).toEqual([{ actions: [unknown(1), released] }])
  })

  test('keep saying that an instance lets go of its component’s target', () => {
    const cleared = [{ event: {}, actions: [{ transitionNodeID: { ...UNSET_GUID } }] }]
    const record = { prototypeInteractions: structuredClone(cleared) } as NodeChange
    releaseUnwrittenTargets([record])
    expect(record.prototypeInteractions).toEqual(cleared)
  })

  test('naming a value nested too deep to read do not stop the file from opening', () => {
    const alias = { guid: guid(3) }
    let value: Record<string, unknown> = { dataType: 'ALIAS', value: { alias } }
    for (let depth = 0; depth < 70; depth++)
      value = {
        dataType: 'EXPRESSION',
        value: { expressionValue: { expressionFunction: 'NOT', expressionArguments: [value] } }
      }
    const set = { targetVariable: { id: alias }, targetVariableData: value }
    const record = { prototypeInteractions: [{ actions: [set] }] } as NodeChange
    expect(motionVariableAliases(record)).toEqual([alias])
  })
})
