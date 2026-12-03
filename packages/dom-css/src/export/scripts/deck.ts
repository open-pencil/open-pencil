/**
 * Presents the deck the page holds as presenting in the editor does: one slide at a time, fitted
 * to the window, at the slide the address names (`#3`). A click, →, Space, or Enter plays the
 * slide's next build step, or moves on to the next slide through its transition, after which the
 * slide's first step plays; ← goes back, cutting to the slide before as it ended. A slide with an
 * After delay transition moves on by itself that long after it appears. Reduced motion cuts.
 */
export function presentDeck(): void {
  const deck = document.querySelector<HTMLElement>('.op-deck')
  const stage = deck?.querySelector<HTMLElement>('.op-deck-stage')
  if (!deck || !stage) return
  const slides = [...deck.querySelectorAll<HTMLElement>('.op-deck-slide')]
  if (slides.length === 0) return
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  let current = 0
  let moving = false
  let timer = 0

  const fit = () => {
    const scale = Math.min(innerWidth / stage.offsetWidth, innerHeight / stage.offsetHeight)
    stage.style.scale = String(scale)
  }
  const animations = (slide: HTMLElement) => slide.getAnimations({ subtree: true })
  const targetOf = (animation: Animation) =>
    animation.effect instanceof KeyframeEffect && animation.effect.target instanceof HTMLElement
      ? animation.effect.target
      : null
  // A build step's own layer, not a layer inside one, whose motion plays as its slide does.
  const waiting = (animation: Animation) => {
    const target = targetOf(animation)
    return target?.dataset.buildStep === undefined ? null : target
  }
  const stepOf = (animation: Animation) => Number(waiting(animation)?.dataset.buildStep)
  // Motion a timeline set not to start by itself stays paused, as the export wrote it.
  const held = new WeakSet<Animation>()
  const authored = (animation: Animation) =>
    animation.playState === 'paused' && waiting(animation) === null
  const finite = (animation: Animation) =>
    animation.effect?.getComputedTiming().iterations !== Infinity

  const remember = () => history.replaceState(null, '', `#${current + 1}`)
  const schedule = () => {
    clearTimeout(timer)
    const delay = slides[current].dataset.delay
    if (delay !== undefined && current < slides.length - 1)
      timer = window.setTimeout(() => go(current + 1), Number(delay) * 1000)
  }
  // A slide coming on waits, its build and motion held at their start, until it has arrived.
  const hold = (slide: HTMLElement) => {
    for (const element of slide.querySelectorAll<HTMLElement>('[data-build-step]'))
      element.style.animationPlayState = ''
    for (const animation of animations(slide)) {
      if (authored(animation)) held.add(animation)
      animation.pause()
      animation.currentTime = 0
    }
  }
  const start = (slide: HTMLElement) => {
    for (const animation of animations(slide))
      if (waiting(animation) === null && !held.has(animation)) animation.play()
  }
  const show = (index: number) => {
    slides.forEach((slide, at) => slide.toggleAttribute('data-shown', at === index))
    // The stage is as large as the slide on show, fitted to the window.
    stage.style.width = `${slides[index].offsetWidth}px`
    stage.style.height = `${slides[index].offsetHeight}px`
    fit()
    current = index
    remember()
    schedule()
  }
  const go = (index: number) => {
    if (moving || index < 0 || index >= slides.length || index === current) return
    const from = slides[current]
    const to = slides[index]
    const seconds = still ? 0 : Number(from.dataset.seconds)
    // Steps already started end where they go, as the presenter draws them while it moves on;
    // those not started stay waiting.
    for (const animation of animations(from))
      if (waiting(animation) && animation.playState === 'running') animation.finish()
    to.setAttribute('data-shown', '')
    hold(to)
    if (!seconds) {
      show(index)
      start(to)
      return
    }
    moving = true
    clearTimeout(timer)
    // Both slides fit in the stage while one gives way to the other, each centred in it.
    stage.style.width = `${Math.max(from.offsetWidth, to.offsetWidth)}px`
    stage.style.height = `${Math.max(from.offsetHeight, to.offsetHeight)}px`
    fit()
    deck.dataset.leaving = String(current)
    from.dataset.deckRole = 'from'
    to.dataset.deckRole = 'to'
    window.setTimeout(() => {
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
    for (const animation of animations(to)) {
      if (authored(animation)) continue
      if (finite(animation)) animation.finish()
      else animation.play()
    }
  }
  const forward = () => {
    if (moving) return
    const steps = animations(slides[current]).filter(
      (animation) => waiting(animation) && animation.playState === 'paused'
    )
    if (steps.length === 0) {
      go(current + 1)
      return
    }
    let next = Infinity
    for (const animation of steps) next = Math.min(next, stepOf(animation))
    for (const animation of steps) if (stepOf(animation) === next) animation.play()
  }

  window.addEventListener('resize', fit)
  window.addEventListener('click', forward)
  window.addEventListener('keydown', (event) => {
    if (['ArrowRight', ' ', 'Enter', 'PageDown'].includes(event.key)) forward()
    else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(event.key)) back()
    else return
    event.preventDefault()
  })
  // The slide the address names, by its number, or the first.
  const asked = Number(location.hash.slice(1))
  const first = Number.isInteger(asked) && asked >= 1 ? Math.min(slides.length, asked) - 1 : 0
  show(first)
  hold(slides[first])
  start(slides[first])
}
