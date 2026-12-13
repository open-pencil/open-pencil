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
 * Plays each Lottie animation on the page not yet playing, looping from the start: every
 * `<canvas>` that names its file in `data-lottie-src`, with the dotLottie player loaded from its
 * CDN. Fragments put on one page together each carry a copy, which runs after its own markup, so
 * each starts the canvases that are new, and none starts one twice.
 */
export function playLottie(): void {
  const canvases = [
    ...document.querySelectorAll<HTMLCanvasElement>(
      'canvas[data-lottie-src]:not([data-lottie-playing])'
    )
  ]
  if (canvases.length === 0) return
  for (const canvas of canvases) canvas.setAttribute('data-lottie-playing', '')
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
