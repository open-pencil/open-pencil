/** The media type of a `.lottie` archive, as the dotLottie spec names it. */
export const DOTLOTTIE_MIME_TYPE = 'application/zip+dotlottie'

/** The media type of an animation file in `format`. */
export const lottieMimeType = (format: 'json' | 'lottie') =>
  format === 'json' ? 'application/json' : DOTLOTTIE_MIME_TYPE
