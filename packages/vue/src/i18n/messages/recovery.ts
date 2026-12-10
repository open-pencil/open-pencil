export const recoveryMessageDefaults = {
  sectionTitle: 'Unsaved work',
  sectionDescription:
    'Unsaved changes kept from documents closed without saving or open when OpenPencil quit. Open one to keep working on it.',
  crashNote: 'Kept after a crash',
  restoreFailed: 'Could not restore this document.',
  discardFailed: 'Could not discard this copy.',
  settingsTitle: 'Recovery',
  settingsDescription: 'Control local crash-recovery copies for unsaved documents.',
  preserveUnsavedWork: 'Automatically preserve unsaved work',
  preserveUnsavedWorkDescription:
    'Store local recovery copies so documents can be restored after an unexpected shutdown.',
  autosaveFiles: 'Save files automatically',
  autosaveFilesDescription:
    'Write edits to the .fig file a document was opened from or saved to, a few seconds after each change. A file changed by another app is never overwritten.',
  discard: 'Discard'
} as const
