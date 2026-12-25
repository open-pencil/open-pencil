import { extname, resolve } from 'node:path'

import { defineCommand } from 'citty'

import { fittedLayerRenderer, headlessRenderNodes } from '@open-pencil/core/io/formats/raster'
import {
  LIBRARY_THUMBNAIL_SIZE,
  publishLibraryInDocument,
  readPublishedLibraryRevision
} from '@open-pencil/core/library'
import type { LibraryLocation } from '@open-pencil/scene-graph'

import { bold, dim, fmtList, ok, printError } from '#cli/format'
import { editDocumentFile, loadDocument, populateWholeDocument } from '#cli/headless'

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

function place(location: LibraryLocation | null): string {
  if (!location) return 'not recorded'
  if (location.kind === 'file') return location.path
  if (location.kind === 'bucket') {
    return `bucket ${location.bucket} at ${location.endpoint}, document ${location.documentId}`
  }
  if (location.kind === 'cloud')
    return `Cloud workspace ${location.workspaceId} at ${location.origin}`
  return 'community gallery'
}

/** What a file publishes as a library, and the libraries it uses with where it finds them. */
async function describeFile(file: string) {
  const graph = await loadDocument(file)
  const published = await readPublishedLibraryRevision(graph)
  return {
    file,
    publishes: published && {
      libraryId: published.manifest.libraryId,
      name: published.manifest.name,
      revisionId: published.manifest.revisionId,
      publishedAt: published.manifest.publishedAt,
      assets: published.manifest.assets.map((asset) => asset.name)
    },
    uses: [...graph.enabledLibraries.values()]
      .filter((binding) => binding.enabled)
      .map((binding) => ({
        libraryId: binding.libraryId,
        name: binding.name ?? binding.libraryId,
        revisionId: binding.revisionId,
        location: binding.location ?? null
      }))
  }
}

const list = defineCommand({
  meta: {
    name: 'list',
    description: 'Show the library a .fig file publishes and the libraries it uses'
  },
  args: {
    file: { type: 'positional', description: 'Design file', required: true },
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const { file, publishes, uses } = await describeFile(resolve(args.file))
    if (args.json) {
      console.log(JSON.stringify({ file, publishes, uses }, null, 2))
      return
    }
    console.log('')
    console.log(bold(`  ${file}`))
    console.log(
      publishes
        ? `  Publishes ${publishes.name} (${publishes.libraryId}) @ ${publishes.revisionId}, ${count(publishes.assets.length, 'asset')}`
        : dim('  Publishes no library')
    )
    console.log('')
    if (uses.length === 0) {
      console.log(dim('  Uses no libraries'))
    } else {
      console.log(bold(`  Uses ${count(uses.length, 'library', 'libraries')}`))
      console.log('')
      console.log(
        fmtList(
          uses.map((library) => ({
            header: `${library.name} (${library.libraryId})`,
            details: { revision: library.revisionId, at: place(library.location) }
          })),
          { compact: true }
        )
      )
    }
    console.log('')
  }
})

const publish = defineCommand({
  meta: {
    name: 'publish',
    description: 'Publish a .fig file as a component library: the file keeps the published version'
  },
  args: {
    file: { type: 'positional', description: 'Library .fig file', required: true },
    id: { type: 'string', description: 'Stable library ID', required: true },
    name: { type: 'string', description: 'Library name', required: true },
    description: { type: 'string', description: 'Revision description' },
    json: { type: 'boolean', description: 'Output as JSON' }
  },
  async run({ args }) {
    const file = resolve(args.file)
    if (extname(file).toLowerCase() !== '.fig') {
      printError('A library is published into its own .fig file')
      process.exit(1)
    }
    const revision = await editDocumentFile(file, file, async (save) => {
      const graph = await loadDocument(file)
      populateWholeDocument(graph)
      const published = await publishLibraryInDocument(graph, {
        libraryId: args.id,
        name: args.name,
        description: args.description,
        renderThumbnail: fittedLayerRenderer(headlessRenderNodes, LIBRARY_THUMBNAIL_SIZE)
      })
      await save(graph)
      return published
    })
    if (args.json) {
      console.log(JSON.stringify(revision.manifest, null, 2))
      return
    }
    console.log(
      ok(`Published ${revision.manifest.name} @ ${revision.manifest.revisionId} in ${file}`)
    )
  }
})

export default defineCommand({
  meta: {
    name: 'libraries',
    description: 'Publish .fig files as component libraries and show the libraries files use'
  },
  subCommands: { list, publish }
})
