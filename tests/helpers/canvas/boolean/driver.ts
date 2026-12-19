import type { Page } from '@playwright/test'

import type { SceneNode } from '@open-pencil/scene-graph'

import type * as BooleanScenes from '#tests/helpers/canvas/boolean/scene'
import { pageScene } from '#tests/helpers/canvas/page-scene'

export function booleanScenesDriver(page: () => Page) {
  const scenes = pageScene<typeof BooleanScenes>(page, '/tests/helpers/canvas/boolean/scene.ts')
  const editWithUndo = (id: string, changes: Partial<SceneNode>, label: string) =>
    page().evaluate(
      ({ nodeId, nodeChanges, undoLabel }) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        store.updateNodeWithUndo(nodeId, nodeChanges, undoLabel)
        store.clearSelection()
      },
      { nodeId: id, nodeChanges: changes, undoLabel: label }
    )
  return {
    showStrokeAlignment: () => scenes.build('createBooleanStrokeAlignmentScene'),
    showFillBlends: () => scenes.build('createBooleanFillBlendScene'),
    showImageOperand: () => scenes.build('createBooleanImageOperandScene'),
    showGradientRefit: () => scenes.build('createBooleanGradientRefitScene'),
    showFilledFrameRefit: () => scenes.build('createBooleanFilledFrameRefitScene'),
    roundCutter: (id: string) => editWithUndo(id, { cornerRadius: 60 }, 'Round cutter'),
    widenRow: (id: string) => editWithUndo(id, { width: 280, height: 160 }, 'Widen row')
  }
}
