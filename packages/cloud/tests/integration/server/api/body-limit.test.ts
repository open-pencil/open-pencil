import { describe, expect, test } from 'bun:test'

import { cloudTestApp } from '#cloud-tests/helpers/app'
import { cloudTestConfig } from '#cloud-tests/helpers/config'
import { responseJSON } from '#cloud-tests/helpers/response'
import {
  CLOUD_API_MAX_BODY_BYTES,
  CLOUD_MAX_DOCUMENT_IMAGES,
  commitImageUploadsSchema,
  commitUploadSchema
} from '#cloud/contract'
import { type CloudActor } from '#cloud/server'
import * as v from 'valibot'

const config = cloudTestConfig()

const admin: CloudActor = {
  userId: 'alice',
  email: 'alice@example.com',
  name: 'Alice',
  deploymentRole: 'admin'
}

async function postWorkspace(name: string) {
  const { app } = await cloudTestApp({ config, actor: admin })
  return app.request('/api/workspaces', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: config.publicURL },
    body: JSON.stringify({ name })
  })
}

describe('Cloud API request bodies', () => {
  test('refuse a body past the API limit before reading it', async () => {
    const response = await postWorkspace('x'.repeat(CLOUD_API_MAX_BODY_BYTES))
    expect(response.status).toBe(413)
    expect(
      await responseJSON(
        response,
        v.object({ error: v.object({ code: v.literal('invalid_request') }) })
      )
    ).toEqual({ error: { code: 'invalid_request' } })
  })

  test('take a body within it', async () => {
    expect((await postWorkspace('Studio')).status).toBe(201)
  })

  test('fit the largest bodies the contract allows, which list every image of a document', () => {
    const checksum = `${'A'.repeat(43)}=`
    const images = Array.from({ length: CLOUD_MAX_DOCUMENT_IMAGES }, (_, index) => index)
    const commit = v.parse(commitUploadSchema, {
      checksum,
      name: 'n'.repeat(200),
      images: images.map((index) => ({ name: `${index}`.padStart(128, 'i'), checksum }))
    })
    const imageUploads = v.parse(commitImageUploadsSchema, {
      uploads: images.map(() => ({ uploadId: crypto.randomUUID(), checksum }))
    })
    for (const body of [commit, imageUploads]) {
      expect(new TextEncoder().encode(JSON.stringify(body)).byteLength).toBeLessThan(
        CLOUD_API_MAX_BODY_BYTES
      )
    }
  })
})
