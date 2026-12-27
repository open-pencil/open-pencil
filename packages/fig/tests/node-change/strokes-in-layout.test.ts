import { describe, expect, test } from 'bun:test'

import { nodeChangeToProps } from '#fig/node-change/index'

describe('strokes included in auto layout', () => {
  test('come from the saved bordersTakeSpace flag', () => {
    const props = nodeChangeToProps(
      { type: 'FRAME', stackMode: 'VERTICAL', bordersTakeSpace: true },
      []
    )

    expect(props.strokesIncludedInLayout).toBe(true)
  })

  test('stay out of layout when the flag is not saved', () => {
    const props = nodeChangeToProps({ type: 'FRAME', stackMode: 'VERTICAL' }, [])

    expect(props.strokesIncludedInLayout).toBe(false)
  })
})
