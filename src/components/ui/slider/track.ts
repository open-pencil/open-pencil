/**
 * Where a share of a panel slider's range sits along its track, from 0 at one end to 1 at the
 * other. The track reaches half a thumb past the slider at each end, so the thumb stays inside it
 * while the pointer maps to the value across the slider, as Figma's does (`src/theme/input/slider.ts`).
 */
export function trackPosition(share: number): string {
  return `calc(0.4375rem + (100% - 0.875rem) * ${share})`
}
