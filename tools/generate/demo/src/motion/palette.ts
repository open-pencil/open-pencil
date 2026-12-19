/** Lumen's dark look, which every frame of the motion example is drawn in. */
export const LUMEN = {
  page: '#08080B',
  ink: '#0E0E12',
  surface: '#17171D',
  raised: '#23232B',
  line: '#2F2F39',
  text: '#F5F5F7',
  soft: '#C4C4D0',
  muted: '#9B9BAA',
  faint: '#4A4A58',
  violet: '#8B5CF6',
  lilac: '#A78BFA',
  deep: '#6D28D9',
  pink: '#EC4899',
  amber: '#F59E0B',
  sun: '#FDE68A',
  green: '#4ADE80',
  sky: '#38BDF8',
  dusk: '#1A1033'
} as const

/** The phone screens' size. */
export const PHONE = { width: 390, height: 844, radius: 44 } as const

/** The size of the wide boards, the landing hero and the isometric stack: a 16:9 browser view. */
export const WIDE = { width: 1280, height: 720 } as const
