import { CAPS, patchConsole, Ring, type ConsoleEntry } from '@th/core'

// The optional head script and the main widget are separate IIFEs. Only the first widget can take the buffer.
const key = Symbol.for('huester.embed.early')
const page = window as Window & { [key]?: () => ReturnType<typeof listen> }

function listen() {
  const logs = new Ring<ConsoleEntry>(CAPS.console)
  const restore = patchConsole(logs, console, window, Date.now, ['error', 'warn'])
  return () => {
    restore()
    return logs
  }
}

export function preloadErrors() {
  if (page[key]) return
  const stop = listen()
  // The host may never load embed.js.
  const timer = window.setTimeout(() => {
    delete page[key]
    stop().clear()
  }, 60_000)
  page[key] = () => {
    delete page[key]
    window.clearTimeout(timer)
    return stop
  }
}

export function bufferErrors() {
  return page[key]?.() ?? listen()
}
