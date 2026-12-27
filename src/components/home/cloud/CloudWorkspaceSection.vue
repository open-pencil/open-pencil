<script setup lang="ts">
import { computedAsync, useLocalStorage, useOnline } from '@vueuse/core'
import { computed, onScopeDispose, shallowRef, watch } from 'vue'

import { searchFold } from '@open-pencil/std/strings'
import { useDocumentWorkspace } from '@open-pencil/vue/document/workspace'
import { useMessages } from '@open-pencil/vue/i18n'

import { cloudSyncState } from '@/app/cloud/documents/status'
import { refreshHomeCloud } from '@/app/cloud/home'
import { findCloudServer } from '@/app/cloud/servers/store'
import { cloudAPIClient, cloudConnection } from '@/app/cloud/sessions/connection'
import { CLOUD_STORAGE_PROVIDER_ID } from '@/app/cloud/sessions/token'
import { openWorkspaceMembers } from '@/app/cloud/workspaces/manage'
import { useDateFormat } from '@/app/i18n/date'
import {
  sameStorageLocation,
  storageLocationOf,
  type StorageDocument,
  type StorageLocation
} from '@/app/integrations/storage'
import { getLocalCanvasStore, type LocalCanvasMeta } from '@/app/storage/local-store'
import {
  pendingSyncCount,
  readConflictedDocuments,
  syncUIState,
  uploadProgressByCanvas
} from '@/app/storage/sync'
import { createStoredDocument } from '@/app/storage/workspace/create'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'
import { createStorageWorkspaceSource } from '@/app/storage/workspace/source'
import { openStorageDocumentInNewTab } from '@/app/tabs'
import DocumentDeleteDialog from '@/components/home/document/DocumentDeleteDialog.vue'

import CloudWorkspaceView from './CloudWorkspaceView.vue'
import type { CloudDocumentRow } from './types'

/** One workspace of the server Home shows, listed with this device's copies and their state. */
const {
  serverId,
  workspace,
  query = ''
} = defineProps<{
  serverId: string
  workspace: { id: string; name: string; role: 'viewer' | 'editor' | 'admin' }
  /** Home's search, already folded with `searchFold`. */
  query?: string
}>()

const t = useMessages('cloud/editor')
const dates = useDateFormat()
const online = useOnline()
const view = useLocalStorage<'grid' | 'list'>('open-pencil:home-files-view', 'grid')
const location = computed<StorageLocation>(() => ({
  providerId: CLOUD_STORAGE_PROVIDER_ID,
  profileId: serverId,
  containerId: workspace.id
}))

// What this device holds, shown when the server cannot list the workspace.
const fallback = shallowRef<StorageDocument[]>([])
const files = useDocumentWorkspace<StorageDocument>({
  source: createStorageWorkspaceSource(
    (snapshot) => {
      fallback.value = snapshot.documents
    },
    () => location.value
  ),
  refreshInterval: 60_000,
  previewConcurrency: 6
})
// A save, an upload, a conflict, or a choice changes a document's copy or its queue.
const documentsChanged = shallowRef(0)
onScopeDispose(onStorageWorkspaceEvent(() => documentsChanged.value++))
// Both reads re-run when the workspace or its files change; a slower earlier read never
// overwrites a newer one.
const metas = computedAsync<ReadonlyMap<string, LocalCanvasMeta>>(async () => {
  const requested = location.value
  // Read before the await, so the sync engine's progress re-runs this too.
  void [files.documents.value, syncUIState.value, pendingSyncCount.value, documentsChanged.value]
  const all = await getLocalCanvasStore().listMetas(true)
  const here = all.filter((meta) => sameStorageLocation(storageLocationOf(meta), requested))
  return new Map(here.map((meta) => [meta.id, meta]))
}, new Map())
/** The documents whose first queued save waits on the person's choice. */
const conflicted = computedAsync<ReadonlySet<string>>(() => {
  void [syncUIState.value, pendingSyncCount.value, documentsChanged.value]
  return readConflictedDocuments()
}, new Set())

const usage = computedAsync<{ usedBytes: number; totalBytes: number | null } | null>(async () => {
  void files.documents.value
  const workspaceId = workspace.id
  const server = findCloudServer(serverId)
  const discovery = cloudConnection(serverId).discovery
  if (!server || !discovery) return null
  try {
    const { limits, usage: used } = await cloudAPIClient(
      server,
      discovery
    ).getWorkspaceEntitlements(workspaceId)
    return { usedBytes: used.committedStorageBytes, totalBytes: limits.maximumStorageBytes }
  } catch {
    // Usage is a detail; the files still list without it.
    return null
  }
}, null)

watch(location, () => {
  fallback.value = []
  void files.refresh()
})
watch(
  files.documents,
  (documents) => {
    for (const document of documents) void files.loadPreview(document.id)
  },
  { immediate: true }
)

const listed = computed(() => (files.error.value ? fallback.value : files.documents.value))
const rows = computed<CloudDocumentRow[]>(() =>
  listed.value.map((document) => ({
    id: document.id,
    name: document.name,
    kind: document.kind,
    previewURL: files.previewURL(document.id),
    editedAt: dates.relative(document.updatedAt),
    sync: cloudSyncState(
      metas.value.get(document.id) ?? null,
      uploadProgressByCanvas.value.has(document.id),
      online.value,
      conflicted.value.has(document.id)
    ),
    permission: workspace.role === 'viewer' ? 'view' : 'edit',
    libraryName: document.library?.name
  }))
)
const state = computed(() => {
  if (files.error.value) return online.value ? 'error' : 'offline'
  return files.loading.value && !files.documents.value.length ? 'loading' : 'ready'
})
const roles = computed(() => ({
  viewer: t.value.roleViewer,
  editor: t.value.roleEditor,
  admin: t.value.roleAdmin
}))

const matching = computed(() =>
  query ? rows.value.filter((row) => searchFold(row.name).includes(query)) : rows.value
)

/** Conflicts are resolved in the document, so Review opens the first one. */
function reviewConflicts() {
  const conflicted = rows.value.find((row) => row.sync === 'conflict')
  if (conflicted) open(conflicted)
}

const deleting = shallowRef<StorageDocument | null>(null)
/**
 * What deleting the asked-about document does, said again for a library, which leaves the
 * workspace with it; kept while the dialog animates closed.
 */
const deletingDescription = shallowRef<string>(t.value.homeTrashMoveDescription)
watch(deleting, (document) => {
  if (!document) return
  deletingDescription.value = document.library
    ? t.value.homeTrashLibraryDescription({ name: document.library.name })
    : t.value.homeTrashMoveDescription
})
function requestDelete(row: CloudDocumentRow) {
  deleting.value = listed.value.find((candidate) => candidate.id === row.id) ?? null
}

function open(row: CloudDocumentRow) {
  const document = listed.value.find((candidate) => candidate.id === row.id)
  if (!document) return
  // Opening reports its own failure.
  void openStorageDocumentInNewTab(document, location.value).catch(() => undefined)
}

/** The workspace's files, and the server's workspaces, which may have changed elsewhere too. */
function refresh() {
  void refreshHomeCloud({ fresh: true })
  void files.refresh()
}
</script>

<template>
  <CloudWorkspaceView
    v-model:view="view"
    :heading="workspace.name"
    :role="roles[workspace.role]"
    :documents="matching"
    :state="state"
    :usage="usage"
    :can-create="workspace.role !== 'viewer'"
    :can-delete="workspace.role !== 'viewer'"
    @open="open"
    @delete="requestDelete"
    @members="openWorkspaceMembers(serverId, workspace.id)"
    @refresh="refresh"
    @new-design="createStoredDocument(location)"
    @review-conflicts="reviewConflicts"
  />
  <DocumentDeleteDialog
    v-model:document="deleting"
    :location="location"
    :description="deletingDescription"
  />
</template>
