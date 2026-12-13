import dedent from 'dedent'

import { es, jsx, vue } from '@open-pencil/emit'

import { claimName } from '../storybook/names'
import type { ComponentElement, ComponentNode } from './model'

/**
 * Whether a component's own module draws a Lottie canvas, which needs the player: in its tree, or
 * in content it passes to another component's instance-swap property, which it renders itself.
 * Another component's own canvases are that component's.
 */
export function holdsLottie(node: ComponentNode): boolean {
  if (node.type === 'reference')
    return (node.swaps ?? []).some((swap) => swap.content.some(holdsLottie))
  return node.type === 'element' && (node.lottie !== undefined || node.children.some(holdsLottie))
}

/**
 * The player of a React component's Lottie canvases: each plays its file, looping from the
 * start, from when React attaches it until it detaches it.
 */
const REACT_LOTTIE = es.parseModule(dedent`
  import { DotLottie as $DotLottie } from '@lottiefiles/dotlottie-web'

  function $play(canvas: HTMLCanvasElement | null) {
    const src = canvas?.dataset.lottieSrc
    if (!canvas || !src) return
    const player = new $DotLottie({ canvas, src, autoplay: true, loop: true })
    return () => player.destroy()
  }
`)

/**
 * The player of a Vue component's Lottie canvases, one ref a canvas: Vue calls a ref again on
 * each update, so a canvas starts its player once and stops it when it goes, as when a property
 * hides it, and every player stops with the component.
 */
const VUE_LOTTIE = es.parseModule(dedent`
  import { onBeforeUnmount as $onBeforeUnmount } from 'vue'
  import { DotLottie as $DotLottie } from '@lottiefiles/dotlottie-web'

  const $players = new Map<string, { canvas: HTMLCanvasElement; player: $DotLottie }>()
  const $refs = new Map<string, (canvas: unknown) => void>()
  function $play(key: string) {
    let ref = $refs.get(key)
    if (!ref) {
      ref = (canvas: unknown) => {
        const playing = $players.get(key)
        if (playing?.canvas === canvas) return
        playing?.player.destroy()
        $players.delete(key)
        const src = canvas instanceof HTMLCanvasElement ? canvas.dataset.lottieSrc : undefined
        if (canvas instanceof HTMLCanvasElement && src)
          $players.set(key, {
            canvas,
            player: new $DotLottie({ canvas, src, autoplay: true, loop: true })
          })
      }
      $refs.set(key, ref)
    }
    return ref
  }
  $onBeforeUnmount(() => {
    for (const { player } of $players.values()) player.destroy()
  })
`)

/** The player a component's module declares, and the ref each of its Lottie canvases takes. */
export interface LottiePlayer<Attribute> {
  imports: es.SyntaxNode[]
  declarations: es.SyntaxNode[]
  /** The attributes that start a canvas's player; none for an element that is no canvas. */
  ref: (node: ComponentElement) => Attribute[]
}

const isImport = (node: es.SyntaxNode) => node.type === 'ImportDeclaration'

/**
 * The player's names, each apart from the names the module declares already, such as a component
 * called `DotLottie` or a property called `playLottie`.
 */
function claimed<Name extends string>(names: Record<Name, string>, taken: Set<string>) {
  const entries = Object.entries(names) as [Name, string][]
  return Object.fromEntries(
    entries.map(([placeholder, base]) => [placeholder, claimName(base, taken)])
  ) as Record<Name, string>
}

/** The template filled with the player's names, its imports apart from the rest. */
function player(template: ReturnType<typeof es.parseModule>, names: Record<string, string>) {
  const filled = Object.fromEntries(
    Object.entries(names).map(([placeholder, name]) => [`$${placeholder}`, es.identifier(name)])
  )
  const module = es.fill(template, filled).body
  return {
    imports: module.filter(isImport),
    declarations: module.filter((node) => !isImport(node))
  }
}

/** A React component's player, when its module draws a Lottie canvas: `ref={playLottie}`. */
export function reactLottie(tree: ComponentNode, taken: Set<string>): LottiePlayer<es.SyntaxNode> {
  if (!holdsLottie(tree)) return { imports: [], declarations: [], ref: () => [] }
  const names = claimed({ DotLottie: 'DotLottie', play: 'playLottie' }, taken)
  return {
    ...player(REACT_LOTTIE, names),
    ref: (node) =>
      node.lottie === undefined
        ? []
        : [jsx.attribute('ref', jsx.container(es.identifier(names.play)))]
  }
}

/** A Vue component's player, when its module draws a Lottie canvas: `:ref="playLottie(key)"`. */
export function vueLottie(tree: ComponentNode, taken: Set<string>): LottiePlayer<vue.VueAttribute> {
  if (!holdsLottie(tree)) return { imports: [], declarations: [], ref: () => [] }
  const names = claimed(
    {
      DotLottie: 'DotLottie',
      players: 'lottiePlayers',
      refs: 'lottieRefs',
      play: 'playLottie',
      onBeforeUnmount: 'onBeforeUnmount'
    },
    taken
  )
  return {
    ...player(VUE_LOTTIE, names),
    // Each canvas's class is its own, so it keys the canvas's player.
    ref: (node) =>
      node.lottie === undefined
        ? []
        : [vue.bound('ref', es.call(names.play, [es.string(node.className)]))]
  }
}
