import { inject, provide } from 'vue'
import type { InjectionKey } from 'vue'

import type { LibraryAssetSource } from '#vue/controls/library-assets/types'

export const LIBRARY_ASSET_SOURCE_KEY: InjectionKey<LibraryAssetSource> = Symbol(
  'open-pencil-library-asset-source'
)

/** Offers the file's libraries to the pickers inside this component. */
export function provideLibraryAssetSource(source: LibraryAssetSource) {
  provide(LIBRARY_ASSET_SOURCE_KEY, source)
}

export function useLibraryAssetSource(): LibraryAssetSource | undefined {
  return inject(LIBRARY_ASSET_SOURCE_KEY, undefined)
}
