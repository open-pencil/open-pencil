import { shallowRef } from 'vue'

/** What the component browser opens on. */
export interface LibraryBrowserRequest {
  /** The library whose components it shows; this file's when absent. */
  libraryId?: string
  /** The component or component set it opens on, a node of that library's graph or this file's. */
  nodeId?: string
  /** An instance in this file, whose main component it opens on with the instance's values. */
  instanceId?: string
}

export const libraryBrowserRequest = shallowRef<LibraryBrowserRequest | null>(null)

export function openLibraryBrowser(request: LibraryBrowserRequest = {}): void {
  libraryBrowserRequest.value = request
}

export function closeLibraryBrowser(): void {
  libraryBrowserRequest.value = null
}
