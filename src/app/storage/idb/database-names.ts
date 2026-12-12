/** Stable names for the app's independent IndexedDB databases. */
export const APP_DATABASE_NAMES = {
  chats: 'open-pencil-chats',
  credentials: 'open-pencil-credentials',
  libraries: 'open-pencil-libraries',
  /** The library files a browser was given, by library, to read them again. */
  libraryFiles: 'open-pencil-library-files',
  localCanvas: 'open-pencil-cloud-local',
  localCanvasCovers: 'open-pencil-cloud-local-covers',
  outbox: 'open-pencil-cloud-outbox',
  recovery: 'open-pencil-recovery',
  diagnostics: 'open-pencil-diagnostics',
  skills: 'open-pencil-skills',
  /** Written and deleted once per page, to learn whether the engine stores Blobs. */
  blobProbe: 'open-pencil-blob-probe'
} as const
