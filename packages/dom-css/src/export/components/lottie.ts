import dedent from 'dedent'

import { es, jsx, vue } from '@open-pencil/emit'

import type { ComponentElement, ComponentNode } from './model'

/** The names a component that plays a Lottie animation declares: the player and its ref. */
export const LOTTIE_NAMES = ['DotLottie', 'playLottie'] as const

const PLAY_LOTTIE = es.identifier('playLottie')

/** Whether a component's tree holds a Lottie canvas, which needs the player. */
export function holdsLottie(node: ComponentNode): boolean {
  return node.type === 'element' && (node.lottie !== undefined || node.children.some(holdsLottie))
}

/**
 * The player of a React component's Lottie canvases: each plays its file, looping from the
 * start, from when React attaches it until it detaches it.
 */
const REACT_LOTTIE = es.parseModule(dedent`
  import { DotLottie } from '@lottiefiles/dotlottie-web'

  function playLottie(canvas: HTMLCanvasElement | null) {
    const src = canvas?.dataset.lottieSrc
    if (!canvas || !src) return
    const player = new DotLottie({ canvas, src, autoplay: true, loop: true })
    return () => player.destroy()
  }
`).body

/**
 * The player of a Vue component's Lottie canvases: Vue calls a function ref again on each
 * update, so each canvas starts its player once, and the players stop with the component.
 */
const VUE_LOTTIE = es.parseModule(dedent`
  import { DotLottie } from '@lottiefiles/dotlottie-web'

  const players = new Map<HTMLCanvasElement, DotLottie>()
  function playLottie(canvas: unknown) {
    if (!(canvas instanceof HTMLCanvasElement) || players.has(canvas)) return
    const src = canvas.dataset.lottieSrc
    if (src) players.set(canvas, new DotLottie({ canvas, src, autoplay: true, loop: true }))
  }
  onBeforeUnmount(() => {
    for (const player of players.values()) player.destroy()
  })
`).body

const isImport = (node: es.SyntaxNode) => node.type === 'ImportDeclaration'

/** The player's import and declarations, apart, as a module puts its imports first. */
function parts(module: es.SyntaxNode[], plays: boolean) {
  return plays
    ? { imports: module.filter(isImport), declarations: module.filter((node) => !isImport(node)) }
    : { imports: [], declarations: [] }
}

export const reactLottie = (tree: ComponentNode) => parts(REACT_LOTTIE, holdsLottie(tree))
export const vueLottie = (tree: ComponentNode) => parts(VUE_LOTTIE, holdsLottie(tree))

/** `ref={playLottie}` on a React Lottie canvas. */
export const reactLottieRef = (node: ComponentElement) =>
  node.lottie === undefined ? [] : [jsx.attribute('ref', jsx.container(PLAY_LOTTIE))]

/** `:ref="playLottie"` on a Vue Lottie canvas. */
export const vueLottieRef = (node: ComponentElement) =>
  node.lottie === undefined ? [] : [vue.bound('ref', PLAY_LOTTIE)]
