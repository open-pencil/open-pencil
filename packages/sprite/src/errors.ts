/** A sprite file that cannot be read: truncated, malformed, or over the reader's limits. */
export class SpriteFileError extends Error {
  override name = 'SpriteFileError'
}
