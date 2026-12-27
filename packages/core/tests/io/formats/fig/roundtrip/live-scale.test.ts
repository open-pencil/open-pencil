import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile, populateAllFigPages } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { liveScaledTexts, placedScaledTexts } from '@open-pencil/test-support/scaling'

test.each([
  [1.1, 1.1],
  [2.1, 0.7],
  [1.37, 2.9]
])(
  'a bound size in instances rescaled %p inside %p matches its unbound twin before and after a save',
  async (inner, outer) => {
    await initCodec()
    const { graph, plain, bound } = liveScaledTexts(inner, outer)
    const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
    populateAllFigPages(reopened)
    reconcileVariableBindings(reopened)
    const saved = placedScaledTexts(reopened)

    expect([bound.fontSize, saved.plain.fontSize, saved.bound.fontSize]).toEqual([
      plain.fontSize,
      plain.fontSize,
      plain.fontSize
    ])
  }
)
