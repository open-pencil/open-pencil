/**
 * Presents the deck the page holds as presenting in the editor does: one slide at a time, fitted
 * to the window, at the slide the address names (`#3`). A click, →, Space, or Enter plays the
 * slide's next build step, or moves on to the next slide through its transition, after which the
 * slide's first step plays; ← goes back, cutting to the slide before as it ended. A slide with an
 * After delay transition moves on by itself that long after it appears. Reduced motion cuts.
 */
export const DECK_SCRIPT = `(() => {
  const deck = document.querySelector('.op-deck')
  if (!deck) return
  const stage = deck.querySelector('.op-deck-stage')
  const slides = [...deck.querySelectorAll('.op-deck-slide')]
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  let current = -1
  let moving = false
  let timer = 0
  const fit = () => {
    const scale = Math.min(innerWidth / stage.offsetWidth, innerHeight / stage.offsetHeight)
    stage.style.scale = String(scale)
  }
  const animations = (slide) => slide.getAnimations({ subtree: true })
  const waiting = (animation) => animation.effect?.target?.closest?.('[data-build-step]')
  const finite = (animation) => animation.effect?.getComputedTiming().iterations !== Infinity
  const remember = () => history.replaceState(null, '', '#' + (current + 1))
  const schedule = () => {
    clearTimeout(timer)
    const delay = Number(slides[current].dataset.delay)
    if (slides[current].dataset.delay !== undefined && current < slides.length - 1)
      timer = setTimeout(() => go(current + 1), delay * 1000)
  }
  // A slide coming on waits, its build and motion held at their start, until it has arrived.
  const hold = (slide) => {
    for (const element of slide.querySelectorAll('[data-build-step]')) element.style.animationPlayState = ''
    for (const animation of animations(slide)) {
      animation.pause()
      animation.currentTime = 0
    }
  }
  const start = (slide) => {
    for (const animation of animations(slide)) if (!waiting(animation)) animation.play()
  }
  const show = (index) => {
    slides.forEach((slide, at) => slide.toggleAttribute('data-shown', at === index))
    current = index
    remember()
    schedule()
  }
  const go = (index) => {
    if (moving || index < 0 || index >= slides.length || index === current) return
    const from = slides[current]
    const to = slides[index]
    const seconds = still ? 0 : Number(from.dataset.seconds)
    to.setAttribute('data-shown', '')
    hold(to)
    if (!seconds) {
      show(index)
      start(to)
      return
    }
    moving = true
    clearTimeout(timer)
    deck.dataset.leaving = String(current)
    from.dataset.deckRole = 'from'
    to.dataset.deckRole = 'to'
    setTimeout(() => {
      delete deck.dataset.leaving
      delete from.dataset.deckRole
      delete to.dataset.deckRole
      moving = false
      show(index)
      start(to)
    }, seconds * 1000)
  }
  // The slide before as it ended: every step played, its own motion still going.
  const back = () => {
    if (moving || current <= 0) return
    const to = slides[current - 1]
    show(current - 1)
    for (const animation of animations(to)) finite(animation) ? animation.finish() : animation.play()
  }
  const forward = () => {
    if (moving) return
    const steps = animations(slides[current]).filter(
      (animation) => waiting(animation) && animation.playState === 'paused'
    )
    if (steps.length === 0) return go(current + 1)
    const step = (animation) => Number(waiting(animation).dataset.buildStep)
    const next = Math.min(...steps.map(step))
    for (const animation of steps) if (step(animation) === next) animation.play()
  }
  addEventListener('resize', fit)
  addEventListener('click', forward)
  addEventListener('keydown', (event) => {
    if (['ArrowRight', ' ', 'Enter', 'PageDown'].includes(event.key)) forward()
    else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(event.key)) back()
    else return
    event.preventDefault()
  })
  fit()
  const first = Math.min(slides.length - 1, Math.max(0, Number(location.hash.slice(1)) - 1 || 0))
  show(first)
  hold(slides[first])
  start(slides[first])
})()`
