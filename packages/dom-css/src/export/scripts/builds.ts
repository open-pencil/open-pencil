/**
 * Plays a slide's next build step on a click on the slide, or on →, Space, or Enter for the
 * first slide with a step left: the paused layers of the lowest step start. Fragments put on one
 * page together each carry a copy, of which the first one listens.
 */
export function playBuilds(): void {
  const root = document.documentElement
  if (root.hasAttribute('data-builds-played')) return
  root.setAttribute('data-builds-played', '')

  const stepOf = (layer: HTMLElement) => Number(layer.dataset.buildStep)
  const next = (slide: Element): boolean => {
    const waiting = [...slide.querySelectorAll<HTMLElement>('[data-build-step]')].filter((layer) =>
      getComputedStyle(layer).animationPlayState.includes('paused')
    )
    if (waiting.length === 0) return false
    let step = Infinity
    for (const layer of waiting) step = Math.min(step, stepOf(layer))
    for (const layer of waiting)
      if (stepOf(layer) === step) layer.style.animationPlayState = 'running'
    return true
  }
  document.addEventListener('click', (event) => {
    const slide =
      event.target instanceof Element ? event.target.closest('[data-build-slide]') : null
    if (slide) next(slide)
  })
  document.addEventListener('keydown', (event) => {
    if (!['ArrowRight', ' ', 'Enter'].includes(event.key)) return
    for (const slide of document.querySelectorAll('[data-build-slide]')) if (next(slide)) break
  })
}
