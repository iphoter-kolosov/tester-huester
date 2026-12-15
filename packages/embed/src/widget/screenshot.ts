import { isSensitiveField } from '@th/core'
import { REPLAY_BLOCK_CLASS } from '@th/core/feedback/replay'
import { cloneNode } from 'html-to-image/es/clone-node'
import { embedImages } from 'html-to-image/es/embed-images'
import { embedWebFonts } from 'html-to-image/es/embed-webfonts'
import { checkCanvasDimensions, createImage, nodeToDataURL } from 'html-to-image/es/util'

function visible(node: HTMLElement) {
  if (node.nodeType !== Node.ELEMENT_NODE) return true
  if (node.matches(`script, head, .${REPLAY_BLOCK_CLASS}, [data-huester-private]`)) return false
  if (node.matches('input,textarea,select') && isSensitiveField(node)) return false
  const { display, visibility, opacity } = getComputedStyle(node)
  return display !== 'none' && visibility !== 'hidden' && visibility !== 'collapse' && Number(opacity) !== 0
}

export async function viewportCanvas(pixelRatio = Math.min(2, devicePixelRatio)) {
  const root = document.documentElement
  const { innerWidth: width, innerHeight: height, scrollX, scrollY } = window
  // Offset a clean containing block, independent of the cloned <html>'s computed insets.
  // A transform here would also scroll fixed descendants. Keep the whole stacking tree intact.
  const page = document.createElement('div')
  page.style.cssText = `position:absolute;left:${-scrollX}px;top:${-scrollY}px;
    width:${root.clientWidth}px;height:${root.clientHeight}px`
  const options = { filter: visible }
  // Apply the privacy filter to <html> too. html-to-image normally exempts its root.
  const copy = await cloneNode(root, options)
  if (!copy) throw new Error('Private or hidden page')
  copy.style.overflow = 'visible'
  await embedWebFonts(copy, options)
  await embedImages(copy, options)
  page.append(copy)

  const image = await createImage(await nodeToDataURL(page, width, height))
  const canvas = document.createElement('canvas')
  canvas.width = width * pixelRatio
  canvas.height = height * pixelRatio
  checkCanvasDimensions(canvas)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

export async function screenshot() {
  return (await viewportCanvas()).toDataURL()
}
