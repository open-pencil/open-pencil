import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'

describe('owned node paint previews', () => {
  for (const structural of ['append', 'remove'] as const) {
    test.each(['cancel', 'commit', 'reset'] as const)(
      `%s recaptures a preview-side ${structural} as a structural edit`,
      (terminal) => {
        const editor = createEditor()
        try {
          const first = {
            type: 'SOLID' as const,
            color: { r: 0, g: 0, b: 0, a: 1 },
            opacity: 1,
            visible: true
          }
          const second = {
            ...first,
            color: { r: 1, g: 0, b: 0, a: 1 }
          }
          const original = structural === 'append' ? [first] : [first, second]
          const previewed = structural === 'append' ? [first, second] : [first]
          const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
            fills: original
          })
          const preview = editor.beginNodePreview('Change paint count')
          preview.update(node.id, { fills: previewed })

          if (terminal === 'cancel') preview.cancel()
          else if (terminal === 'commit') preview.commit()
          else {
            preview.reset()
            preview.cancel()
          }

          const expected = terminal === 'commit' ? previewed : original
          expect(node.fills).toEqual(expected)
          if (terminal === 'commit') {
            editor.undoAction()
            expect(node.fills).toEqual(original)
          }
        } finally {
          editor.dispose()
        }
      }
    )
  }

  test.each(['cancel', 'commit'] as const)(
    '%s keeps primitive array entries on their original slots',
    (terminal) => {
      const editor = createEditor()
      try {
        const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
          strokes: [
            {
              type: 'SOLID',
              color: { r: 0, g: 0, b: 0, a: 1 },
              opacity: 1,
              visible: true,
              weight: 1,
              align: 'CENTER',
              dashPattern: [1, 2]
            }
          ]
        })
        const preview = editor.beginNodePreview('Change dash')
        preview.update(node.id, {
          strokes: [{ ...node.strokes[0], dashPattern: [2, 2] }]
        })
        editor.graph.updateNode(node.id, {
          strokes: [{ ...node.strokes[0], dashPattern: [3, 2] }]
        })

        if (terminal === 'cancel') preview.cancel()
        else preview.commit()

        expect(node.strokes[0]?.dashPattern).toEqual([3, 2])
        if (terminal === 'commit') {
          editor.undoAction()
          expect(node.strokes[0]?.dashPattern).toEqual([3, 2])
        }
      } finally {
        editor.dispose()
      }
    }
  )

  test.each(['cancel', 'commit'] as const)(
    '%s follows preview entry references through an outside reorder',
    (terminal) => {
      const editor = createEditor()
      try {
        const first = {
          type: 'IMAGE' as const,
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          imageHash: 'shared-image',
          imageScaleMode: 'CROP' as const,
          imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
        }
        const second = {
          ...first,
          imageTransform: { ...first.imageTransform, m02: 0.25 }
        }
        const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
          fills: [first, second]
        })
        const preview = editor.beginNodePreview('Crop image')
        preview.update(node.id, {
          fills: [{ ...first, imageTransform: { ...first.imageTransform, m02: 0.25 } }, second]
        })
        const previewedFirst = node.fills[0]
        const retainedSecond = node.fills[1]
        editor.graph.updateNode(node.id, {
          fills: [retainedSecond, previewedFirst]
        })

        if (terminal === 'cancel') preview.cancel()
        else preview.commit()

        expect(node.fills.map((fill) => fill.imageTransform?.m02)).toEqual(
          terminal === 'cancel' ? [0.25, 0] : [0.25, 0.25]
        )
        if (terminal === 'commit') {
          editor.undoAction()
          expect(node.fills.map((fill) => fill.imageTransform?.m02)).toEqual([0.25, 0])
        }
      } finally {
        editor.dispose()
      }
    }
  )

  test.each(['cancel', 'commit'] as const)(
    '%s recaptures paint ownership after reset',
    (terminal) => {
      const editor = createEditor()
      try {
        const first = {
          type: 'IMAGE' as const,
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          imageHash: 'shared-image',
          imageScaleMode: 'CROP' as const,
          imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
        }
        const second = {
          ...first,
          imageTransform: { ...first.imageTransform, m02: 0.25 }
        }
        const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
          fills: [first, second]
        })
        const preview = editor.beginNodePreview('Crop image')
        preview.update(node.id, {
          fills: [{ ...first, imageTransform: { ...first.imageTransform, m02: 0.5 } }, second]
        })
        preview.reset()

        const externallyEditedSecond = { ...second, opacity: 0.4 }
        editor.graph.updateNode(node.id, { fills: [first, externallyEditedSecond] })
        preview.update(node.id, {
          fills: [
            { ...first, imageTransform: { ...first.imageTransform, m02: 0.25 } },
            externallyEditedSecond
          ]
        })

        if (terminal === 'cancel') preview.cancel()
        else preview.commit()

        expect(node.fills[0]?.imageTransform?.m02).toBe(terminal === 'cancel' ? 0 : 0.25)
        expect(node.fills[1]).toEqual(externallyEditedSecond)
        if (terminal === 'commit') {
          editor.undoAction()
          expect(node.fills[0]?.imageTransform?.m02).toBe(0)
          expect(node.fills[1]).toEqual(externallyEditedSecond)
        }
      } finally {
        editor.dispose()
      }
    }
  )

  test.each(['cancel', 'commit'] as const)(
    '%s keeps converged paint entries on their original slots',
    (terminal) => {
      const editor = createEditor()
      try {
        const first = {
          type: 'IMAGE' as const,
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          imageHash: 'shared-image',
          imageScaleMode: 'CROP' as const,
          imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
        }
        const second = {
          ...first,
          imageTransform: { ...first.imageTransform, m02: 0.25 }
        }
        const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
          fills: [first, second]
        })
        const preview = editor.beginNodePreview('Crop image')
        preview.update(node.id, {
          fills: [{ ...first, imageTransform: { ...first.imageTransform, m02: 0.25 } }, second]
        })
        const previewedFirst = node.fills[0]
        const externallyEditedSecond = { ...second, opacity: 0.4 }
        editor.graph.updateNode(node.id, { fills: [previewedFirst, externallyEditedSecond] })

        if (terminal === 'cancel') preview.cancel()
        else preview.commit()

        expect(node.fills[0]?.imageTransform?.m02).toBe(terminal === 'cancel' ? 0 : 0.25)
        expect(node.fills[1]).toEqual(externallyEditedSecond)
        if (terminal === 'commit') {
          editor.undoAction()
          expect(node.fills[0]?.imageTransform?.m02).toBe(0)
          expect(node.fills[1]).toEqual(externallyEditedSecond)
        }
      } finally {
        editor.dispose()
      }
    }
  )

  test.each(['cancel', 'commit'] as const)(
    '%s does not give a removed preview target an ambiguous duplicate survivor',
    (terminal) => {
      const editor = createEditor()
      try {
        const survivor = {
          type: 'SOLID' as const,
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true
        }
        const targetAfter = {
          ...survivor,
          color: { ...survivor.color, r: 1 },
          opacity: 0.5
        }
        const targetLike = { ...targetAfter, color: survivor.color }
        const survivorLike = { ...survivor, visible: false }
        const live = [targetLike, survivorLike, survivorLike]
        const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
          fills: [survivor, survivor, survivor]
        })
        const preview = editor.beginNodePreview('Change paint')
        preview.update(node.id, { fills: [targetAfter, survivor, survivor] })
        editor.graph.updateNode(node.id, { fills: live })

        if (terminal === 'cancel') preview.cancel()
        else preview.commit()

        expect(node.fills).toEqual(live)
        if (terminal === 'commit') {
          editor.undoAction()
          expect(node.fills).toEqual(live)
        }
      } finally {
        editor.dispose()
      }
    }
  )

  test('cancel does not restore a removed paint into a different surviving paint', () => {
    const editor = createEditor()
    try {
      const removed = {
        type: 'IMAGE' as const,
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        imageHash: 'removed',
        imageScaleMode: 'CROP' as const,
        imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
      }
      const surviving = {
        ...removed,
        imageHash: 'surviving',
        imageTransform: { ...removed.imageTransform, m02: 0.25 }
      }
      const externallyEdited = { ...surviving, opacity: 0.4 }
      const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
        fills: [removed, surviving]
      })
      const preview = editor.beginNodePreview('Crop image')
      preview.update(node.id, {
        fills: [
          {
            ...removed,
            imageTransform: { ...removed.imageTransform, m02: 0.25 }
          },
          surviving
        ]
      })
      editor.graph.updateNode(node.id, { fills: [externallyEdited] })

      preview.cancel()

      expect(node.fills).toEqual([externallyEdited])
    } finally {
      editor.dispose()
    }
  })

  test.each(['cancel', 'commit'] as const)(
    '%s preserves an outside sibling leaf edit on the previewed paint',
    (terminal) => {
      const editor = createEditor()
      try {
        const original = {
          type: 'IMAGE' as const,
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          imageHash: 'target',
          imageScaleMode: 'CROP' as const,
          imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
        }
        const survivor = {
          ...original,
          imageTransform: { ...original.imageTransform, m12: 0.5 }
        }
        const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
          fills: [original, survivor, survivor]
        })
        const preview = editor.beginNodePreview('Crop image')
        preview.update(node.id, {
          fills: [
            {
              ...original,
              imageTransform: { ...original.imageTransform, m02: 0.25, m12: 0.5 }
            },
            survivor,
            survivor
          ]
        })
        editor.graph.updateNode(node.id, {
          fills: [
            {
              ...original,
              imageTransform: { ...original.imageTransform, m02: 0.25, m12: 0.75 }
            },
            survivor,
            survivor
          ]
        })

        if (terminal === 'cancel') preview.cancel()
        else preview.commit()

        expect(node.fills[0]?.imageTransform?.m02).toBe(terminal === 'cancel' ? 0 : 0.25)
        expect(node.fills[0]?.imageTransform?.m12).toBe(0.75)
        if (terminal === 'commit') {
          editor.undoAction()
          expect(node.fills[0]?.imageTransform?.m02).toBe(0)
          expect(node.fills[0]?.imageTransform?.m12).toBe(0.75)
        }
      } finally {
        editor.dispose()
      }
    }
  )
})
