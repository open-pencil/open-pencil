export function logCollabSyncError(context: string, error: unknown) {
  console.error(`[Collab] ${context}:`, error)
}
