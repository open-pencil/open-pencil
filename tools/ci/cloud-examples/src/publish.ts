import { parseArgs } from 'node:util'

import { createCloudAPIClient, discoverCloud } from '@open-pencil/cloud/client'

import { exampleCover } from './cover'
import { EXAMPLES } from './examples'
import { describeOutcome, publishExample } from './gallery'
import { publishExampleLibrary } from './library'

/**
 * Publishes the gallery's examples to a Cloud server's community workspace, as the account whose
 * personal access token `CLOUD_COMMUNITY_TOKEN` holds. With a version, an example that is a
 * library is published as one on that version.
 *
 *   bun tools/ci/cloud-examples/src/publish.ts --server <url> --workspace <id>
 *     [--version <name> [--description <text>]]
 */
if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      server: { type: 'string' },
      workspace: { type: 'string' },
      version: { type: 'string' },
      description: { type: 'string' }
    }
  })
  const token = process.env.CLOUD_COMMUNITY_TOKEN
  if (!values.server || !values.workspace || !token) {
    throw new Error(
      'Usage: publish.ts --server <url> --workspace <id> [--version <name> --description <text>], with CLOUD_COMMUNITY_TOKEN set'
    )
  }
  const discovery = await discoverCloud(values.server)
  const cloud = createCloudAPIClient(discovery.apiURL, { accessToken: token })
  const release = values.version
    ? { name: values.version, description: values.description ?? '' }
    : undefined
  for (const example of EXAMPLES) {
    const bytes = await example.build()
    const outcome = await publishExample({
      cloud,
      workspaceId: values.workspace,
      name: example.name,
      description: example.description,
      license: example.licensing?.license ?? null,
      credits: example.licensing?.credits ?? [],
      bytes,
      cover: await exampleCover(bytes),
      release,
      objectFetch: (input, init) => fetch(input, init)
    })
    console.log(describeOutcome(outcome))
    const target = example.library && outcome.release
    if (!example.library || !target) continue
    const { libraryId } = example.library
    if (target.library) {
      console.log(`${example.name}: library ${libraryId} already published on the release`)
    } else if (!target.holdsBuild) {
      // The release was named at an earlier build, which this run's file may not match.
      console.warn(
        `${example.name}: library ${libraryId} not published; the release's version holds an earlier build`
      )
    } else {
      const library = await publishExampleLibrary({
        cloud,
        workspaceId: values.workspace,
        documentId: outcome.documentId,
        versionId: target.versionId,
        libraryId,
        name: example.name,
        bytes,
        objectFetch: (input, init) => fetch(input, init)
      })
      console.log(`${example.name}: library ${libraryId} ${library}`)
    }
  }
}
