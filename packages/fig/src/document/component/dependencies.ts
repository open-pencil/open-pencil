import { vectorStyleTable } from '#fig/document/style-dependencies'
import {
  assignedSlotContent,
  forEachOverrideRecord,
  symbolDataOf,
  type ComponentPropAssignment
} from '#fig/instance-overrides/types'
import { changeToTargets } from '#fig/node-change/interactions/read'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange, Paint } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

interface DependencyDefinition {
  type?: string
  initialValue?: ComponentPropAssignment['value']
  varValue?: ComponentPropAssignment['varValue']
  preferredValues?: { instanceSwapValues?: Array<{ key?: string; version?: string }> }
}

/** Source dependencies, including inactive defaults needed for later edits. No value/name guessing. */
export function componentDependencies(
  node: NodeChange,
  resolveReference?: (reference: NodeChange['variableSetID']) => string | undefined,
  reportExternalPreferred?: (key: string) => void
): ReadonlySet<string> {
  const dependencies = new Set<string>()
  const add = (guid: GUID | undefined): void => {
    if (guid) dependencies.add(guidToString(guid))
  }
  const assignment = (value: ComponentPropAssignment): void => {
    add(value.value?.guidValue)
    add(value.varValue?.value?.symbolIdValue?.guid)
  }
  forEachOverrideRecord(node, (source, override) => {
    add(symbolDataOf(source)?.symbolID)
    add(override?.overriddenSymbolID)
    for (const definition of (source.componentPropDefs as DependencyDefinition[] | undefined) ??
      []) {
      if (definition.type === 'INSTANCE_SWAP')
        assignment({ value: definition.initialValue, varValue: definition.varValue })
      if (definition.type === 'INSTANCE_SWAP' || definition.type === 'SLOT') {
        for (const preferred of definition.preferredValues?.instanceSwapValues ?? []) {
          if (!preferred.key) continue
          const id = resolveReference?.({
            assetRef: { key: preferred.key, version: preferred.version }
          })
          if (!id) {
            if (!reportExternalPreferred)
              throw new Error(`Unresolved preferred component ${preferred.key}`)
            reportExternalPreferred(preferred.key)
            continue
          }
          dependencies.add(id)
        }
      }
    }
    for (const value of (source.componentPropAssignments as
      | ComponentPropAssignment[]
      | undefined) ?? [])
      assignment(value)
  })
  return dependencies
}

/** The layers a node's interactions, or an instance's claims on them, change instances to. */
export function changeToDependencies(node: NodeChange): ReadonlySet<string> {
  const dependencies = new Set<string>()
  forEachOverrideRecord(node, (source) => {
    for (const id of changeToTargets(source.prototypeInteractions)) dependencies.add(id)
  })
  return dependencies
}

/** Content frames that instance slot assignments name; they live on the internal canvas. */
export function slotContentDependencies(node: NodeChange): ReadonlySet<string> {
  const dependencies = new Set<string>()
  forEachOverrideRecord(node, (source) => {
    for (const value of (source.componentPropAssignments as
      | ComponentPropAssignment[]
      | undefined) ?? []) {
      const content = assignedSlotContent(value.varValue?.value)
      if (content) dependencies.add(guidToString(content))
    }
  })
  return dependencies
}

function addPatternSources(paints: readonly Paint[] | undefined, dependencies: Set<string>) {
  for (const paint of paints ?? []) {
    if (paint.type === 'PATTERN' && paint.sourceNodeId) {
      dependencies.add(guidToString(paint.sourceNodeId))
    }
  }
}

export function patternSourceDependencies(node: NodeChange): ReadonlySet<string> {
  const dependencies = new Set<string>()
  forEachOverrideRecord(node, (source) => {
    addPatternSources(source.fillPaints, dependencies)
    addPatternSources(source.strokePaints, dependencies)
    addPatternSources(source.textDecorationFillPaints, dependencies)
    for (const region of vectorStyleTable(source)) {
      addPatternSources(region.fillPaints, dependencies)
    }
    for (const range of source.textData?.styleOverrideTable ?? []) {
      addPatternSources(range.fillPaints, dependencies)
      addPatternSources(range.textDecorationFillPaints, dependencies)
    }
  })
  return dependencies
}
