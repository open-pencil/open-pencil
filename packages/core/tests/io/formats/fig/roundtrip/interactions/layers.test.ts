import { expect, test } from 'bun:test'

import { encodeArchive, open } from '#core-tests/helpers/fig/archive'
import { guidKey, recordsOf } from '#core-tests/helpers/fig/patch'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { Interaction, InteractionTransition } from '@open-pencil/scene-graph/interactions'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { reopenFig } from '@open-pencil/test-support/fig/fixtures'
import { layerNamed } from '@open-pencil/test-support/traversal'

const push: InteractionTransition = {
  style: 'PUSH_FROM_BOTTOM',
  duration: 0.4,
  easing: {
    easing: 'CUSTOM_SPRING',
    spring: { stiffness: 300, damping: 17, mass: 2, type: 'PHYSICAL' }
  },
  matchLayers: true
}

function screens() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const button = graph.createNode('RECTANGLE', page.id, { name: 'Button', width: 40, height: 20 })
  const about = graph.createNode('FRAME', page.id, { name: 'About', width: 100, height: 100 })
  const collection = graph.createCollection('State')
  const tries = graph.createVariable('Tries', 'FLOAT', collection.id, 0)
  const signedIn = graph.createVariable('Signed in', 'BOOLEAN', collection.id, false)
  return { graph, page, button, about, tries, signedIn }
}

test('every trigger and action comes back from a saved file', async () => {
  const { graph, button, about, tries, signedIn } = screens()
  const click = (id: string, actions: Interaction['actions']): Interaction => ({
    id,
    trigger: { type: 'ON_CLICK' },
    actions
  })
  const interactions: Interaction[] = [
    click('7:1', [
      {
        type: 'LINK',
        navigation: 'NAVIGATE',
        targetId: about.id,
        transition: push,
        resetScroll: true
      }
    ]),
    {
      id: '7:2',
      trigger: { type: 'MOUSE_ENTER', delay: 0.2 },
      actions: [
        {
          type: 'LINK',
          navigation: 'OVERLAY',
          targetId: about.id,
          transition: { style: 'DISSOLVE', duration: 0.3, easing: easingPreset('OUT_CUBIC') },
          overlayPosition: { x: 12, y: -8 }
        }
      ]
    },
    {
      id: '7:3',
      trigger: { type: 'AFTER_TIMEOUT', timeout: 0.8 },
      actions: [{ type: 'LINK', navigation: 'CHANGE_TO', targetId: null, transition: null }]
    },
    {
      id: '7:4',
      trigger: { type: 'ON_KEY_DOWN', device: 'KEYBOARD', keyCodes: [16, 75] },
      actions: [{ type: 'BACK' }, { type: 'CLOSE' }]
    },
    {
      id: '7:5',
      trigger: { type: 'ON_DRAG' },
      actions: [{ type: 'URL', url: 'https://example.com', newTab: true }]
    },
    click('7:7', [
      {
        type: 'LINK',
        navigation: 'SCROLL_TO',
        targetId: about.id,
        transition: null,
        scrollOffset: { x: 0, y: -24 }
      }
    ]),
    click('7:6', [
      {
        type: 'SET_VARIABLE',
        variableId: tries.id,
        value: {
          expression: 'FORMULA',
          type: 'FLOAT',
          value: { operator: 'add', operands: [{ aliasId: tries.id }, 1] }
        }
      },
      {
        type: 'CONDITIONAL',
        blocks: [
          { condition: { aliasId: signedIn.id }, actions: [{ type: 'CLOSE' }] },
          {
            condition: null,
            actions: [
              { type: 'LINK', navigation: 'SCROLL_TO', targetId: about.id, transition: null },
              { type: 'SET_VARIABLE', variableId: signedIn.id, value: true }
            ]
          }
        ]
      }
    ])
  ]
  graph.updateNode(button.id, { interactions })
  const reopened = await reopenFig(graph)

  const names = new Map(
    [
      [about, layerNamed(reopened, 'About')] as const,
      ...[tries, signedIn].map(
        (variable) =>
          [
            variable,
            [...reopened.variables.values()].find((v) => v.name === variable.name)
          ] as const
      )
    ].map(([before, after]) => [after?.id ?? '', before.id])
  )
  const read = JSON.stringify(layerNamed(reopened, 'Button').interactions, (_, value) =>
    typeof value === 'string' ? (names.get(value) ?? value) : value
  )
  expect(JSON.parse(read)).toEqual(interactions)
})

/** Interactions as Figma wrote them, with fields and an action OpenPencil does not model. */
async function figmaFile() {
  const { graph, button, about } = screens()
  graph.updateNode(button.id, { name: 'Button' })
  const parsed = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
  const record = (name: string) => {
    const found = parsed.nodeChanges.find((change) => change.name === name)
    if (!found?.guid) throw new Error(`Missing ${name}`)
    return { ...found, guid: found.guid }
  }
  const saved = [
    {
      id: { sessionID: 9, localID: 1 },
      event: { interactionType: 'ON_CLICK', interactionDuration: 0 },
      actions: [
        {
          transitionNodeID: record(about.name).guid,
          connectionType: 'INTERNAL_NODE',
          navigationType: 'NAVIGATE',
          extraScrollOffset: { x: 4, y: 0 }
        }
      ],
      isDeleted: false,
      stateManagementVersion: 1
    },
    {
      id: { sessionID: 9, localID: 2 },
      event: { interactionType: 'ON_VOICE', voiceEventPhrase: 'open' },
      actions: [
        { connectionType: 'SET_VARIABLE_MODE', targetVariableModeID: { sessionID: 1, localID: 4 } },
        {
          // A screen deleted since, which Figma's files keep naming.
          transitionNodeID: { sessionID: 88, localID: 4 },
          connectionType: 'INTERNAL_NODE',
          navigationType: 'NAVIGATE'
        }
      ],
      isDeleted: false
    }
  ]
  for (const change of parsed.nodeChanges)
    if (change.name === 'Button') change.prototypeInteractions = saved
  return { bytes: encodeArchive(parsed), saved, buttonKey: guidKey(record('Button')) }
}

test('records Figma wrote go back as they were, beside an edit to another', async () => {
  const { bytes, saved, buttonKey } = await figmaFile()
  const written = async (graph: SceneGraph) =>
    recordsOf(await exportFigFile(graph)).get(buttonKey)?.prototypeInteractions
  expect(await written(await parseFigFile(bytes.slice().buffer))).toEqual(saved)

  const graph = await open(bytes)
  const button = layerNamed(graph, 'Button')
  const [first, second] = button.interactions
  graph.updateNode(button.id, {
    interactions: [{ ...first, trigger: { type: 'ON_PRESS' } }, second]
  })
  expect(await written(graph)).toEqual([
    { ...saved[0], event: { interactionType: 'ON_PRESS' } },
    saved[1]
  ])

  graph.updateNode(button.id, { interactions: [] })
  expect(await written(graph)).toEqual([])
})
