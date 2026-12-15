import {
  ActionRecorder, assembleBundle, CAPS, captureEnv, patchConsole, redactUrl, Ring,
  scrubTokens, wrapFetchXhr, type ActionStep, type ConsoleEntry, type NetworkEntry,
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

export function startCapture(logs = new Ring<ConsoleEntry>(CAPS.console)) {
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
