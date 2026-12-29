import { LibraryRevisionCache } from '@/app/libraries/catalog/cache'

type CacheDatabaseName = NonNullable<ConstructorParameters<typeof LibraryRevisionCache>[0]>

/**
 * This machine's cache of library versions, in a database of its own for each case.
 * `LibraryRevisionCache` infers its database-name parameter from the app's single default name, so
 * the parameter reads as that one literal even though any name opens a database; the widening
 * happens here once.
 */
export function isolatedLibraryCache(): LibraryRevisionCache {
  const databaseName: string = `library-cache-${crypto.randomUUID()}`
  const cache = new LibraryRevisionCache(databaseName as CacheDatabaseName)
  opened.push(cache)
  return cache
}

const opened: LibraryRevisionCache[] = []

/** Closes every cache `isolatedLibraryCache` made since the last call; run it after each test. */
export async function closeLibraryCaches(): Promise<void> {
  await Promise.all(opened.splice(0).map((cache) => cache.close()))
}
