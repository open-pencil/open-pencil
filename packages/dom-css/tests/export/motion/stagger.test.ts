import { expect, test } from 'bun:test'

import { sceneNodeToDesignDocument, serializeHTML } from '@open-pencil/dom-css/export'
import { SceneGraph } from '@open-pencil/scene-graph'
import { DEFAULT_MOTION_TIMELINE } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

test('a piece the timeline ends on mid-move is where the stagger has it then', () => {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 400,
    height: 100,
    timeline: { ...DEFAULT_MOTION_TIMELINE, duration: 1, loop: false }
  })
  const text = graph.createNode('TEXT', frame.id, {
    text: 'Hi',
    width: 200,
    height: 40,
    motionPresets: [
      {
        kind: 'text_stagger',
        offset: 0.5,
        settings: {
          textDelayGrouping: 'PARAGRAPH',
          opacityEnabled: true,
          duration: 1,
          easing: easingPreset('LINEAR')
        }
      }
    ]
  })
  const keyframes = sceneNodeToDesignDocument(graph, text.id).keyframes?.join('\n') ?? ''
  const piece = keyframes.split('\n').find((rule) => rule.includes('-piece-'))
  // It starts halfway through the timeline and is halfway through its move when it ends.
  expect(piece).toMatch(/100% \{[^}]*opacity: 0\.5;/)
})

test('indented markup adds no whitespace between the pieces, where it would show', () => {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 400, height: 100 })
  const text = graph.createNode('TEXT', frame.id, {
    text: 'Hi there',
    width: 200,
    height: 40,
    motionPresets: [
      {
        kind: 'text_stagger',
        offset: 0,
        settings: {
          textDelayGrouping: 'CHARACTER',
          opacityEnabled: true,
          duration: 1,
          easing: easingPreset('LINEAR')
        }
      }
    ]
  })
  const html = serializeHTML(sceneNodeToDesignDocument(graph, text.id), { indent: true })
  // By character, a word's letters are pieces in an element of their own, a level below the text.
  expect(html).toMatch(/>H<\/span><span [^>]*>i<\/span><\/span><span [^>]*> <\/span>/)
  expect(html).not.toContain('\n')
})
