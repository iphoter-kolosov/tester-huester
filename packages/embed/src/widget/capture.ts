import {
  ActionRecorder, assembleBundle, bestSelector, CAPS, captureEnv, markElements, patchConsole, redactUrl, Ring,
  scrubTokens, wrapFetchXhr, type ActionStep, type ConsoleEntry, type NetworkEntry, type Prim,
} from '@th/core'

function safeUrl(raw: string) {
  try {
    const url = new URL(raw, location.href)
    url.username = ''
    url.password = ''
    return redactUrl(url.href)
  } catch {
    return scrubTokens(raw)
  }
}

export function startCapture() {
  const logs = new Ring<ConsoleEntry>(CAPS.console)
  const network = new Ring<NetworkEntry>(CAPS.network)
  const actions = new Ring<ActionStep>(CAPS.actions)
  const recorder = new ActionRecorder(actions)
  const restoreConsole = patchConsole(logs, console, window)
  const restoreNetwork = wrapFetchXhr(network)
  recorder.start()
  return {
    snapshot() {
      const env = captureEnv()
      env.url = safeUrl(env.url)
      return assembleBundle({
        env, console: logs,
        actions: actions.all().map((a) => ({ ...a, url: safeUrl(a.url) })),
        network: network.all().map((n) => ({ ...n, url: safeUrl(n.url), error: n.error && scrubTokens(n.error) })),
      })
    },
    stop() {
      recorder.stop()
      restoreConsole()
      restoreNetwork()
      actions.clear()
      network.clear()
      logs.clear()
    },
  }
}

export function elementsUnder(prims: Prim[], scale: number, host: HTMLElement) {
  return markElements(prims, scale, (x, y) => document.elementsFromPoint(x, y)
    .filter((el) => el !== host && el !== document.documentElement && el !== document.body)
    .slice(0, 12).map((el) => {
      const r = el.getBoundingClientRect()
      return {
        tag: el.tagName.toLowerCase(), box: { x: r.left, y: r.top, w: r.width, h: r.height },
        selector: () => bestSelector(el),
      }
    }))
}
