import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { compileScript } from '@open-pencil/core/tools'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { readComments } from '@open-pencil/scene-graph/comments'
import { reopenFig } from '@open-pencil/test-support/fig/fixtures'
import { layerNamed } from '@open-pencil/test-support/traversal'

/** A document with a Card frame holding a Title, as a script would build it. */
async function document() {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  await compileScript(`
    const card = figma.createFrame()
    card.name = 'Card'
    card.x = 100
    card.y = 50
    card.resize(200, 120)
    const title = figma.createText()
    title.name = 'Title'
    card.appendChild(title)
  `)(figma)
  const named = (name: string) => layerNamed(graph, name)
  return { graph, figma, card: named('Card'), title: named('Title') }
}

describe('openpencil comments', () => {
  test('a script comments on a layer, which pins it to the top-level frame', async () => {
    const { graph, figma, card, title } = await document()
    const comment = await compileScript(`
      return openpencil.addComment('Make the **title** bigger', {
        node: ${JSON.stringify(title.id)},
        x: 4,
        author: 'Reviewer'
      }).toJSON()
    `)(figma)

    expect(comment).toMatchObject({
      text: 'Make the **title** bigger',
      author: 'Reviewer',
      resolved: false,
      node: { id: card.id, name: 'Card' },
      replies: []
    })
    expect(readComments(graph)).toHaveLength(1)
  })

  test('an agent finds open feedback, answers it and resolves it', async () => {
    const { figma, title } = await document()
    await compileScript(`
      openpencil.addComment('Too small', { node: ${JSON.stringify(title.id)}, author: 'Dana' })
      openpencil.addComment('Already fixed', { x: 10, y: 10, author: 'Dana' }).resolve()
    `)(figma)

    const result = await compileScript(`
      const open = openpencil.getComments({ resolved: false })
      for (const comment of open) comment.reply('Bumped it to 24px', { author: 'Claude' }).resolve()
      return {
        open: open.length,
        stillOpen: openpencil.getComments({ resolved: false }).length,
        claude: openpencil.getComments({ author: 'Claude' }).map((comment) => comment.replies)
      }
    `)(figma)

    expect(result).toEqual({
      open: 1,
      stillOpen: 0,
      claude: [[expect.objectContaining({ author: 'Claude', text: 'Bumped it to 24px' })]]
    })
  })

  test('comments survive saving the .fig file and opening it again', async () => {
    await initCodec()
    const { graph, figma } = await document()
    await compileScript(`
      const comment = openpencil.addComment('Check spacing', { x: 5, y: 6 })
      comment.reply('Done').resolve()
      openpencil.addComment('Gone').remove()
    `)(figma)

    const reopened = await reopenFig(graph)
    expect(readComments(reopened)).toEqual(readComments(graph))
    expect(readComments(reopened).filter((thread) => !thread.deleted)).toHaveLength(1)
  })

  test('changing a deleted comment names it instead of writing it back', async () => {
    const { figma } = await document()
    const run = compileScript(`
      const comment = openpencil.addComment('Gone')
      comment.remove()
      comment.resolve()
    `)
    await expect(run(figma)).rejects.toThrow('was deleted')
  })

  test('a region comment follows its layer and survives saving and reopening the .fig', async () => {
    await initCodec()
    const { graph, figma, card } = await document()
    const created = await compileScript(`
      return openpencil.addComment('Keep this card', {
        region: { x: 110, y: 60, width: 150, height: 80 },
        author: 'Reviewer'
      }).toJSON()
    `)(figma)

    expect(created).toMatchObject({
      position: { x: 110, y: 60 },
      region: { x: 110, y: 60, width: 150, height: 80 },
      node: { id: card.id }
    })

    graph.updateNode(card.id, { x: 300, y: 200 })
    const moved = await compileScript(`
      return openpencil.getComments()[0].toJSON()
    `)(figma)
    expect(moved).toMatchObject({ region: { x: 310, y: 210, width: 150, height: 80 } })

    const reopened = await reopenFig(graph)
    expect(readComments(reopened)).toEqual(readComments(graph))
    expect(readComments(reopened)[0]?.region).toMatchObject({ x: 10, y: 10, width: 150, height: 80 })
  })
})
