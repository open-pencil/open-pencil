/** The part of the dotLottie player the page uses. */
interface DotLottieModule {
  DotLottie: new (config: {
    canvas: HTMLCanvasElement
    src: string
    autoplay: boolean
    loop: boolean
  }) => unknown
}

/**
 * Plays each Lottie animation on the page, looping from the start: every `<canvas>` that names
 * its file in `data-lottie-src`, with the dotLottie player loaded from its CDN once the page has
 * one. Fragments put on one page together each carry a copy, of which the first one plays.
 */
export function playLottie(): void {
  const root = document.documentElement
  if (root.hasAttribute('data-lottie-played')) return
  root.setAttribute('data-lottie-played', '')

  const canvases = document.querySelectorAll<HTMLCanvasElement>('canvas[data-lottie-src]')
  if (canvases.length === 0) return
  const player = 'https://cdn.jsdelivr.net/npm/@lottiefiles/dotlottie-web@0.83.2/+esm'
  void (import(player) as Promise<DotLottieModule>).then(({ DotLottie }) => {
    const players = []
    for (const canvas of canvases) {
      const src = canvas.dataset.lottieSrc
      if (src) players.push(new DotLottie({ canvas, src, autoplay: true, loop: true }))
    }
    return players
  })
}
