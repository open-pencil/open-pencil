import { LocalLibraryCatalog } from '@/app/libraries/catalog/local'

type CatalogDatabaseName = NonNullable<ConstructorParameters<typeof LocalLibraryCatalog>[0]>

/**
 * This browser's library cache, in a database of its own for each case. `LocalLibraryCatalog`
 * infers its database-name parameter from the app's single default name, so the parameter reads as
 * that one literal even though any name opens a database; the widening happens here once.
 */
export function isolatedLibraryCache(): LocalLibraryCatalog {
  const databaseName: string = `library-cache-${crypto.randomUUID()}`
  return new LocalLibraryCatalog(databaseName as CatalogDatabaseName)
}
