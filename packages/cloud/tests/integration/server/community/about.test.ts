import { afterEach, describe, expect, test } from 'bun:test'

import { closeGalleries, gallery } from '#cloud-tests/helpers/community'
import { outcome } from '#cloud-tests/helpers/contract'

afterEach(closeGalleries)

describe('what a community document says about itself', () => {
  test('lists the description its editors set, which is not a change to the file', async () => {
    const server = await gallery()
    const tour = await server.document(server.workspace.community, 'Tour')
    await server.save(tour, null, 'first')
    const listed = async () => {
      const [document] = (await server.visitorAPI.community.list()).body.documents
      if (!document) throw new Error('The gallery lists nothing')
      return document
    }
    const before = await listed()

    await server.ownerAPI.documents.update({
      params: { documentId: tour },
      body: { description: '  A tour of the editor.  ' }
    })
    expect(await listed()).toEqual({ ...before, description: 'A tour of the editor.' })
    const { documents } = await server.ownerAPI.documents.list({
      params: { workspaceId: server.workspace.community }
    })
    expect(documents[0]).toMatchObject({ description: 'A tour of the editor.' })

    await server.ownerAPI.documents.update({
      params: { documentId: tour },
      body: { description: '' }
    })
    expect(await listed()).toEqual(before)
    expect(
      await outcome(
        server.visitorAPI.documents.update({
          params: { documentId: tour },
          body: { description: 'Spam' }
        })
      )
    ).toMatchObject({ status: 401 })
  })

  test('lists the license and credits its editors set, and keeps what an update leaves out', async () => {
    const server = await gallery()
    const tour = await server.document(server.workspace.community, 'Tour')
    await server.save(tour, null, 'first')
    const listed = async () => {
      const [document] = (await server.visitorAPI.community.list()).body.documents
      if (!document) throw new Error('The gallery lists nothing')
      return document
    }
    const shadcn = {
      name: 'shadcn/ui',
      author: 'shadcn',
      url: 'https://ui.shadcn.com',
      license: 'MIT'
    }
    const credits = [
      shadcn,
      { name: 'Geist', author: 'Vercel', url: 'https://vercel.com/font', license: 'OFL-1.1' }
    ]

    await server.ownerAPI.documents.update({
      params: { documentId: tour },
      body: { description: 'A kit.', license: 'MIT', credits }
    })
    expect(await listed()).toMatchObject({ description: 'A kit.', license: 'MIT', credits })
    await server.ownerAPI.documents.update({
      params: { documentId: tour },
      body: { description: 'The kit.' }
    })
    expect(await listed()).toMatchObject({ description: 'The kit.', license: 'MIT', credits })
    const { documents } = await server.ownerAPI.documents.list({
      params: { workspaceId: server.workspace.community }
    })
    expect(documents[0]).toMatchObject({ license: 'MIT', credits })

    await server.ownerAPI.documents.update({
      params: { documentId: tour },
      body: { license: null, credits: [] }
    })
    expect(await listed()).toMatchObject({ description: 'The kit.', license: null, credits: [] })
    for (const body of [
      { license: 'MIT; DROP' },
      { credits: [{ ...shadcn, url: 'http://ui.shadcn.com' }] }
    ]) {
      expect(
        await outcome(server.ownerAPI.documents.update({ params: { documentId: tour }, body }))
      ).toMatchObject({ status: 400 })
    }
  })
})
