export type PendingRequest = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
  /** Times the call's run from now, once the app says it started after waiting for its turn. */
  started?: () => void
}
