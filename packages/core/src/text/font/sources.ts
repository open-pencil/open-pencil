import type { FontFaceStyle } from '@open-pencil/scene-graph/font-style'

import type { WebFontProviderId } from '#core/text/web-font/resolver'

export interface FontInfo {
  family: string
  fullName: string
  style: string
  postscriptName: string
}

export type LocalFontAccessState = 'unsupported' | 'prompt' | 'granted' | 'denied'
export type FontFamilySource = 'local' | 'bundled' | 'fallback' | WebFontProviderId
/** Where a loaded face came from; `stand-in` is an open font drawn in a missing family's place. */
export type FontLoadedSource = FontFamilySource | 'registered' | 'stand-in'

export interface FontFamilyOption {
  family: string
  source: FontFamilySource
}

/**
 * Keeps what font providers send between sessions, so a face downloads once whatever text it
 * draws. Each method may fail; a failure only costs another download.
 */
export interface WebFontStore {
  /**
   * The providers' catalogues and the files each face resolves to, kept for unifont, which
   * dates its own entries and fetches again a week after.
   */
  readMetadata(key: string): Promise<unknown>
  writeMetadata(key: string, value: unknown): Promise<void>
  /** A font file by the URL it came from: providers version their URLs, so it never changes. */
  readFile(url: string): Promise<ArrayBuffer | null>
  writeFile(url: string, data: ArrayBuffer): Promise<void>
}

export type HostFontLoader = (family: string, style: string) => Promise<ArrayBuffer | null>

/** The installed face a PostScript name names, with its weight and slant, or `null` for none. */
export type HostPostScriptLookup = (postscriptName: string) => Promise<FontFaceStyle | null>

/** Why an installed face could not be loaded, when the host can tell. */
export type FontUnavailableReason = 'unsupported-format'

/** Thrown by a {@link HostFontLoader} for an installed face whose outlines cannot be drawn. */
export class UnsupportedFontFormatError extends Error {
  readonly reason: FontUnavailableReason = 'unsupported-format'

  constructor(family: string, style: string) {
    super(`Font outlines are in an unsupported format: ${family} ${style}`)
    this.name = 'UnsupportedFontFormatError'
  }
}
