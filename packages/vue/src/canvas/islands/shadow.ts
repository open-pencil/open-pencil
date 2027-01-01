import { onBeforeUnmount, onMounted, shallowRef, type Ref } from 'vue'

/**
 * Styles of an island's own document; the app's styles do not reach into it. Whether it takes the
 * pointer is still said around it.
 */
const ISLAND_CSS =
  ':host{all:initial;display:block;pointer-events:inherit}*,*::before,*::after{box-sizing:border-box}'

/**
 * A container inside a shadow root of `host`, created once `host` mounts, styled only by the
 * island's base styles and `shared`, sheets every island adopts: the app's styles do not reach
 * into it, nor its styles out.
 */
export function useShadowContainer(
  host: Readonly<Ref<HTMLElement | null>>,
  shared: readonly CSSStyleSheet[] = []
) {
  const container = shallowRef<HTMLElement | null>(null)
  onMounted(() => {
    if (!host.value) return
    const shadow = host.value.attachShadow({ mode: 'open' })
    const base = new CSSStyleSheet()
    base.replaceSync(ISLAND_CSS)
    shadow.adoptedStyleSheets = [base, ...shared]
    const mount = document.createElement('div')
    shadow.append(mount)
    container.value = mount
  })
  // WebKit crashes when a sheet changes while a shadow root whose host is gone still adopts it.
  onBeforeUnmount(() => {
    const shadow = host.value?.shadowRoot
    if (shadow) shadow.adoptedStyleSheets = []
  })
  return container
}
