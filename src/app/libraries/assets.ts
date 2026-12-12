import { shallowRef } from 'vue'

import { importLibraryAssets, type ComponentLibraryRevision } from '@open-pencil/core/library'
import type { SceneGraph, SharedStyleKind, VariableType } from '@open-pencil/scene-graph'
import { variableAssetKey } from '@open-pencil/scene-graph/asset-keys'
import { sharedStyleTypeForKind } from '@open-pencil/scene-graph/shared-styles'
import type {
  LibraryAssetSource,
  LibraryStyleOption,
  LibraryVariableOption
} from '@open-pencil/vue/controls/library-assets'

import type { EditorStore } from '@/app/editor/session'

/**
 * A library the document uses, at the revision it uses; or, where that one can't be read, at the
 * latest, which stands in for it until the person takes the update. `boundRevisionId` is then the
 * revision the document's binding named when it was read.
 */
export type EnabledLibraryRevision = {
  libraryId: string
  revision: ComponentLibraryRevision
  boundRevisionId?: string
}

/** The document a source offers libraries to: its graph and the revisions it uses. */
export type LibraryAssetTarget = {
  graph: SceneGraph
  enabled: readonly EnabledLibraryRevision[]
  /** Draws the document again once a library style or variable came in. */
  changed(): void
}

/**
 * Of the revisions a read found, those `graph` still uses: a library disabled or moved to another
 * revision since the read is offered no longer.
 */
export function stillEnabledRevisions(
  graph: SceneGraph,
  read: readonly EnabledLibraryRevision[]
): EnabledLibraryRevision[] {
  return read.filter(({ libraryId, revision, boundRevisionId }) => {
    const binding = graph.enabledLibraries.get(libraryId)
    return (
      binding?.enabled === true &&
      binding.revisionId === (boundRevisionId ?? revision.manifest.revisionId)
    )
  })
}

const SEPARATOR = '\u0000'

function optionId(libraryId: string, revisionId: string, sourceId: string): string {
  return ['library', libraryId, revisionId, sourceId].join(SEPARATOR)
}

/** The revision and the style or variable ID in it that an option names. */
function optionSource(
  id: string,
  enabled: readonly EnabledLibraryRevision[]
): { revision: ComponentLibraryRevision; sourceId: string } | null {
  const [prefix, libraryId, revisionId, sourceId] = id.split(SEPARATOR)
  if (prefix !== 'library' || !sourceId) return null
  const match = enabled.find(
    (item) => item.libraryId === libraryId && item.revision.manifest.revisionId === revisionId
  )
  return match ? { revision: match.revision, sourceId } : null
}

/**
 * The heading each library's options are grouped under: its name, or its name and ID while that
 * heading is another library's too. The pickers group by heading, so each library gets its own,
 * and the Assets panel titles its libraries the same way.
 */
export function libraryHeadings(enabled: readonly EnabledLibraryRevision[]): Map<string, string> {
  const headings = new Map(
    enabled.map(({ libraryId, revision }) => [libraryId, revision.manifest.name])
  )
  const named = new Map(
    enabled.map(({ libraryId, revision }) => [libraryId, revision.manifest.name])
  )
  // Each library takes its ID at most once, so this ends.
  for (;;) {
    const counts = new Map<string, number>()
    for (const heading of headings.values()) counts.set(heading, (counts.get(heading) ?? 0) + 1)
    const clashing = [...headings].filter(
      ([libraryId, heading]) => (counts.get(heading) ?? 0) > 1 && heading === named.get(libraryId)
    )
    if (clashing.length === 0) return headings
    for (const [libraryId, heading] of clashing)
      headings.set(libraryId, `${heading} (${libraryId})`)
  }
}

/** Styles of `kind` the document's libraries publish that it does not hold yet. */
export function libraryStyleOptions(
  graph: SceneGraph,
  enabled: readonly EnabledLibraryRevision[],
  kind: SharedStyleKind
): LibraryStyleOption[] {
  const type = sharedStyleTypeForKind(kind)
  const held = new Set(
    [...graph.getAllNodes()].flatMap((node) =>
      node.sharedStyleType !== null && node.librarySource
        ? [
            `${node.librarySource.identity.libraryId}${SEPARATOR}${node.librarySource.identity.assetKey}`
          ]
        : []
    )
  )
  const headings = libraryHeadings(enabled)
  return enabled.flatMap(({ libraryId, revision }) =>
    revision.manifest.assets.flatMap((asset) => {
      if (asset.type !== 'STYLE' || held.has(`${libraryId}${SEPARATOR}${asset.key}`)) return []
      const layer = revision.graph.getNode(asset.sourceId)
      if (layer?.sharedStyleType !== type || !layer.source.id) return []
      return [
        {
          id: optionId(libraryId, revision.manifest.revisionId, layer.source.id),
          libraryName: headings.get(libraryId) ?? revision.manifest.name,
          name: asset.name
        }
      ]
    })
  )
}

/** Variables of `types` in collections the document's libraries publish that it does not hold. */
export function libraryVariableOptions(
  graph: SceneGraph,
  enabled: readonly EnabledLibraryRevision[],
  types: readonly VariableType[]
): LibraryVariableOption[] {
  // A copy the file deleted holds nothing any more, so the library offers the variable again.
  const held = new Set(graph.getLiveVariables().flatMap((item) => item.key ?? []))
  const headings = libraryHeadings(enabled)
  return enabled.flatMap(({ libraryId, revision }) => {
    const published = new Set(
      revision.manifest.assets
        .filter((asset) => asset.type === 'VARIABLE_COLLECTION')
        .map((asset) => asset.sourceId)
    )
    return revision.graph.getLiveVariables().flatMap((variable) => {
      if (!types.includes(variable.type) || !published.has(variable.collectionId)) return []
      if (held.has(variableAssetKey(variable))) return []
      const color =
        variable.type === 'COLOR' ? revision.graph.resolveColorVariable(variable.id) : undefined
      return [
        {
          id: optionId(libraryId, revision.manifest.revisionId, variable.id),
          libraryName: headings.get(libraryId) ?? revision.manifest.name,
          collection: revision.graph.variableCollections.get(variable.collectionId)?.name ?? '',
          name: variable.name,
          type: variable.type,
          ...(color ? { color } : {})
        }
      ]
    })
  })
}

/**
 * What the pickers offer of the document's libraries, for whichever document `target` reads at
 * the time; none while there is no document.
 */
export function createLibraryAssetSource(
  target: () => LibraryAssetTarget | null
): LibraryAssetSource {
  function bringIn(id: string, kind: 'styles' | 'variables'): string | undefined {
    const current = target()
    const source = current && optionSource(id, current.enabled)
    if (!current || !source) return undefined
    const imported = importLibraryAssets(current.graph, source.revision, {
      [kind]: [source.sourceId]
    })
    current.changed()
    return imported[kind].get(source.sourceId)
  }
  return {
    styles(kind) {
      const current = target()
      return current ? libraryStyleOptions(current.graph, current.enabled, kind) : []
    },
    variables(types) {
      const current = target()
      return current ? libraryVariableOptions(current.graph, current.enabled, types) : []
    },
    importStyle: (id) => bringIn(id, 'styles'),
    importVariable: (id) => bringIn(id, 'variables')
  }
}

/** What `DocumentLibraryAssets` needs of a document's editor. */
export type LibraryAssetEditor = Pick<EditorStore, 'graph' | 'requestRender'>

/**
 * The revisions each document uses, as the last read of it found them, and what its pickers
 * offer of them while it is the active document.
 */
export class DocumentLibraryAssets {
  /**
   * By the document's graph, not its editor: app-level UI such as Manage libraries reads through
   * a stand-in that follows the active tab, which is never the tab's own editor.
   */
  readonly #read = new WeakMap<SceneGraph, EnabledLibraryRevision[]>()
  /** Changes with `#read`, which pickers follow. */
  readonly #version = shallowRef(0)

  constructor(private readonly activeEditor: () => LibraryAssetEditor | null) {}

  readonly source: LibraryAssetSource = createLibraryAssetSource(() => {
    void this.#version.value
    const editor = this.activeEditor()
    const read = editor && this.#read.get(editor.graph)
    if (!editor || !read) return null
    const enabled = stillEnabledRevisions(editor.graph, read)
    return { graph: editor.graph, enabled, changed: () => editor.requestRender() }
  })

  remember(editor: LibraryAssetEditor, revisions: EnabledLibraryRevision[]): void {
    this.#read.set(editor.graph, revisions)
    this.#version.value++
  }
}
