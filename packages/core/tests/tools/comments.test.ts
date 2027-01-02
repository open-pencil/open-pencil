import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import { addComment, getComments, replyToComment, resolveComment } from '#core/tools/comments'

interface Listed {
  comments: {
    id: string
    resolved: boolean
    replies: { author: string }[]
    region?: Rect
  }[]
}

function isListed(value: unknown): value is Listed {
  return typeof value === 'object' && value !== null && 'comments' in value
}

async function list(figma: FigmaAPI, includeResolved?: boolean): Promise<Listed['comments']> {
  const result = await getComments.execute(figma, { includeResolved })
  if (!isListed(result)) throw new Error(`Unexpected result: ${JSON.stringify(result)}`)
  return result.comments
}

describe('comment tools', () => {
  test('agents read open comments, reply, and resolve them', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    await addComment.execute(figma, { text: 'Align the button', x: 20, y: 30, author: 'Dana' })
    const [comment] = await list(figma)
    if (!comment) throw new Error('No comment listed')

    await replyToComment.execute(figma, { id: comment.id, text: 'Aligned to the card edge' })
    await resolveComment.execute(figma, { id: comment.id })

    expect(await list(figma)).toEqual([])
    const [resolved] = await list(figma, true)
    expect(resolved).toMatchObject({
      id: comment.id,
      resolved: true,
      replies: [{ author: 'Agent' }]
    })
  })

  test('an unknown comment is reported, not created', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    expect(await resolveComment.execute(figma, { id: 'c_missing' })).toEqual({
      error: 'No comment c_missing'
    })
    expect(await list(figma, true)).toEqual([])
  })

  test('add_comment accepts a region and list_comments returns it', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const point = await addComment.execute(figma, { text: 'Point note', x: 10, y: 20 })
    const region = await addComment.execute(figma, {
      text: 'Change this section',
      region: { x: 40, y: 60, width: 180, height: 90 }
    })
    expect(point).not.toHaveProperty('region')
    expect(region).toMatchObject({
      text: 'Change this section',
      position: { x: 40, y: 60 },
      region: { x: 40, y: 60, width: 180, height: 90 }
    })
    expect(await list(figma)).toMatchObject([
      { text: 'Point note' },
      { text: 'Change this section', region: { x: 40, y: 60, width: 180, height: 90 } }
    ])
  })

  test('a region needs a positive width and height', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    expect(() =>
      addComment.execute(figma, { text: 'Bad', region: { x: 0, y: 0, width: 0, height: 10 } })
    ).toThrow('region.width')
    expect(await list(figma, true)).toEqual([])
  })
})
