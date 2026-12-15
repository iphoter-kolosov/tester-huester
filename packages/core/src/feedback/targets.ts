import { bestSelector, isSensitiveField, markElements, type Prim } from '../index'
import { REPLAY_BLOCK_CLASS } from './replay'

export function elementsUnder(prims: Prim[], scale: number, host: HTMLElement) {
  return markElements(prims, scale, (x, y) => {
    const stack = document.elementsFromPoint(x, y).filter((el) => el !== host &&
      !el.closest(`.${REPLAY_BLOCK_CLASS}, [data-huester-private]`) && getComputedStyle(el).opacity !== '0')
    const targets = stack.filter((el) => el !== document.documentElement && el !== document.body)
    // Whitespace is a valid target too. Keep the geometry without copying the page's full text into a selector.
    return (targets.length ? targets.slice(0, 12) : stack.slice(0, 1)).map((el) => {
      const r = el.getBoundingClientRect()
      const tag = el.tagName.toLowerCase()
      return {
        tag, box: { x: r.left, y: r.top, w: r.width, h: r.height },
        selector: () => {
          if (!targets.length || el.querySelector('[data-huester-private]') ||
              (el.matches('input,textarea,select') && isSensitiveField(el))) return { css: tag }
          return bestSelector(el)
        },
      }
    })
  })
}
