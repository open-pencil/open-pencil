/** The motion example's name in the gallery. */
export const MOTION_NAME = 'Lumen motion'

/** Its one page. */
export const MOTION_PAGE = 'Motion'

/** The frames on the page, each with a timeline of its own. */
export const MOTION_SCENES = {
  nowPlaying: 'Now Playing',
  concerts: 'Concerts',
  tuning: 'Tuning',
  landing: 'Landing hero',
  isometric: 'Isometric stack',
  interactions: 'Micro-interactions',
  shapes: 'Shape keyframes',
  rings: 'Tuning rings',
  ringsCard: 'Made here',
  handoff: 'Handoff'
} as const

/**
 * The Lottie animations the file holds: two of Airbnb's samples, brought in as files, and the
 * rings drawn here and exported as one. Each is the frame's name on the canvas.
 */
export const MOTION_ANIMATIONS = {
  like: 'Like',
  pin: 'Venue pin',
  rings: 'Tuning rings.json'
} as const
