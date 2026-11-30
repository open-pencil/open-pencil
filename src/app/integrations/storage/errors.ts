/** A write based on a revision the provider has since replaced, as when someone else saved. */
export class StorageRevisionConflictError extends Error {
  override readonly name = 'StorageRevisionConflictError'

  constructor(
    /** The provider's current revision, when it reports one. */
    readonly currentRevision: string | null
  ) {
    super('The stored document changed since this copy was opened')
  }
}

/**
 * The provider cannot take the work as things stand, such as for a signed-out Cloud account or a
 * file in Cloud Trash. Work waits until the person fixes it rather than counting as failed attempts.
 */
export class StorageUnavailableError extends Error {
  override readonly name = 'StorageUnavailableError'
}
