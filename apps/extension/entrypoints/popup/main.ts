import { getConfig, setConfig, DEFAULTS, type Config } from '@/lib/config'
import { newerRelease } from '@/lib/update'
import { normalizeCode, type PairedUser } from '@/lib/pairing'
import { text } from './labels'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const url = $<HTMLInputElement>('url')
const key = $<HTMLInputElement>('key')
const replay = $<HTMLInputElement>('replay')
const code = $<HTMLInputElement>('code')
const pairHint = $('pairHint')
const myVersion = chrome.runtime.getManifest().version
$('ver').textContent = 'v' + myVersion
for (const [id, label] of Object.entries(text)) {
  const element = document.getElementById(id)
  if (element) element.textContent = label
}

function show(c: Config, user?: PairedUser) {
  const connected = !!(c.ownerToken || c.browserToken || c.ingestKey)
  $('disconnected').hidden = connected
  const paired = !!(c.ownerToken || c.browserToken)
  $('pairBox').hidden = paired
  $('who').hidden = !paired
  $('whoName').textContent = c.ownerToken ? text.owner : user?.name || c.browserName
  $('whoProjects').textContent = user ? (user.projects.length ? text.projects + ' · ' + user.projects.map((p) => p.name).join(', ') : text.none) : ''
  $('unpair').textContent = c.ownerToken ? text.manage : text.unpair
  $<HTMLAnchorElement>('browsersLink').href = c.collectorUrl + '/browsers'
  $<HTMLAnchorElement>('ownerLink').href = c.collectorUrl + '/extension/owner'
  $<HTMLButtonElement>('capture').disabled = !connected
  $<HTMLButtonElement>('editor').disabled = !connected
}

getConfig().then(async (c) => {
  void newerRelease(c.collectorUrl, myVersion).then((rel) => {
    if (!rel) return
    const a = $<HTMLAnchorElement>('upd')
    a.href = rel.url
    a.textContent = `⬆ ${text.update} ${rel.version} — ${text.download}`
    a.title = rel.notes.join('\n')
    a.style.display = 'block'
  })
  url.value = c.collectorUrl
  key.value = c.ingestKey
  replay.checked = c.recordReplay
  show(c)
  if (!c.browserToken || c.ownerToken) return
  try {
    const r = await fetch(c.collectorUrl + '/api/browser/pair', { headers: { 'x-th-browser': c.browserToken }, redirect: 'error' })
    const j = (await r.json()) as { ok: boolean; user?: PairedUser }
    if ((await getConfig()).browserToken !== c.browserToken) return
    if (j.ok && j.user) {
      await setConfig({ browserName: j.user.name })
      show(c, j.user)
    } else if (r.status === 401) {
      await setConfig({ browserToken: '', browserName: '' })
      show(await getConfig())
      pairHint.textContent = text.revoked
    }
  } catch {
    // Offline: keep the pairing until the board can confirm revocation.
  }
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.ownerToken) void getConfig().then((c) => show(c))
})

$('pair').addEventListener('click', async () => {
  const c = await getConfig()
  const norm = normalizeCode(code.value)
  if (!norm) {
    pairHint.textContent = text.badCode
    return
  }
  pairHint.textContent = text.connecting
  try {
    const r = await fetch(c.collectorUrl + '/api/browser/pair', {
      method: 'POST', redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: norm }),
    })
    const j = (await r.json()) as { ok: boolean; token?: string; user?: PairedUser }
    if (!j.ok || !j.token || !j.user) {
      pairHint.textContent = text.badCode
      return
    }
    if ((await getConfig()).collectorUrl !== c.collectorUrl) return
    await setConfig({ browserToken: j.token, browserName: j.user.name })
    pairHint.textContent = ''
    code.value = ''
    show(await getConfig(), j.user)
  } catch {
    pairHint.textContent = text.offline
  }
})

$('unpair').addEventListener('click', async () => {
  const c = await getConfig()
  if (c.ownerToken) {
    await chrome.tabs.create({ url: c.collectorUrl + '/extension/owner' })
    return
  }
  await setConfig({ browserToken: '', browserName: '' })
  show(await getConfig())
})

$('save').addEventListener('click', async () => {
  let collectorUrl: string
  try {
    const target = new URL(url.value.trim() || DEFAULTS.collectorUrl)
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.search || target.hash) throw new Error()
    collectorUrl = target.href.replace(/\/+$/, '')
  } catch {
    $('hint').textContent = text.invalid
    return
  }
  const old = await getConfig()
  const changed = old.collectorUrl !== collectorUrl
  if (changed && key.value === old.ingestKey) key.value = ''
  await setConfig({
    collectorUrl, ingestKey: key.value.trim(), recordReplay: replay.checked,
    ...(changed ? { ownerToken: '', browserToken: '', browserName: '', lastProjectId: '' } : {}),
  })
  show(await getConfig())
  $('hint').textContent = text.saved
})

$('capture').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'TH_CAPTURE' })
  window.close()
})

$('editor').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'TH_EDITOR_OPEN', fresh: true })
  window.close()
})
