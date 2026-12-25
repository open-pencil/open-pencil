import type { NodeChange, VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import {
  floatVariableAlias,
  multipliedVariable
} from '@open-pencil/test-support/fig/variable-expressions'

const COLLECTION = 3
const VARIABLE = 4
const FLAT = 10
const RAISED = 11
export const INSTANCE_SCALE = 1.5

const VARIABLE_ALIAS = floatVariableAlias(VARIABLE)

function timesVariable(factor: number): VariableDataEntry {
  return factor === 1 ? VARIABLE_ALIAS : multipliedVariable(VARIABLE_ALIAS, factor)
}

export function shadow(factor: number, length: number) {
  return {
    type: 'DROP_SHADOW' as const,
    color: { r: 0, g: 0, b: 0, a: 0.5 },
    offset: { x: 0, y: length },
    radius: length,
    spread: 0,
    visible: true,
    blendMode: 'NORMAL' as const,
    radiusVar: timesVariable(factor),
    yVar: timesVariable(factor)
  }
}

interface Cards {
  factor: number
  instanceWritesEffects: boolean
}

/** A component with a `factor` × variable shadow and a frame in Raised mode. */
export function cardAndRaisedFrame(factor: number): NodeChange[] {
  return [
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(1), position: '!' } },
    {
      guid: guid(COLLECTION),
      type: 'VARIABLE_SET',
      variableSetModes: [
        { id: guid(FLAT), name: 'Flat', sortPosition: 'a' },
        { id: guid(RAISED), name: 'Raised', sortPosition: 'b' }
      ]
    },
    {
      guid: guid(VARIABLE),
      type: 'VARIABLE',
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: guid(COLLECTION) },
      variableDataValues: {
        entries: [
          { modeID: guid(FLAT), variableData: { dataType: 'FLOAT', value: { floatValue: 4 } } },
          { modeID: guid(RAISED), variableData: { dataType: 'FLOAT', value: { floatValue: 10 } } }
        ]
      }
    },
    {
      guid: guid(5),
      type: 'SYMBOL',
      name: 'Card',
      size: { x: 100, y: 60 },
      parentIndex: { guid: guid(2), position: 'a' },
      effects: [shadow(factor, 4 * factor)]
    },
    {
      guid: guid(6),
      type: 'FRAME',
      size: { x: 300, y: 300 },
      parentIndex: { guid: guid(2), position: 'b' },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: guid(COLLECTION) }, variableModeID: guid(RAISED) }]
      }
    }
  ] as NodeChange[]
}

/** `cardAndRaisedFrame` with an instance of the component, scaled, in the frame. */
export function scaledCards({ factor, instanceWritesEffects }: Cards): NodeChange[] {
  return [
    ...cardAndRaisedFrame(factor),
    {
      guid: guid(7),
      type: 'INSTANCE',
      name: 'Scaled card',
      size: { x: 100 * INSTANCE_SCALE, y: 60 * INSTANCE_SCALE },
      parentIndex: { guid: guid(6), position: 'a' },
      symbolData: { symbolID: guid(5), uniformScaleFactor: INSTANCE_SCALE },
      ...(instanceWritesEffects && {
        effects: [shadow(factor * INSTANCE_SCALE, 4 * factor * INSTANCE_SCALE)]
      })
    }
  ] as NodeChange[]
}

/** The same records with a shader effect before every layer's own effects. */
export function withShaderEffectFirst(records: NodeChange[]): NodeChange[] {
  return records.map((record) =>
    record.effects
      ? { ...record, effects: [{ type: 'CUSTOM', visible: true }, ...record.effects] }
      : record
  )
}
