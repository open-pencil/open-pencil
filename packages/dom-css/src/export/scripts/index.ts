/**
 * Scripts an exported page runs, written as functions so they are type-checked and linted with
 * the rest of the code, and embedded by their own source. Each one stands alone: it imports
 * nothing and reads nothing from outside its body, since only its text reaches the page.
 */
export function inlineScript(script: () => void): string {
  return `(${script.toString()})()`
}

export { playBuilds } from './builds'
export { presentDeck } from './deck'
export { playLottie } from './lottie'
