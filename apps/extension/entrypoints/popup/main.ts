import { getConfig, setConfig, DEFAULTS } from '@/lib/config'
import { newerRelease } from '@/lib/update'
import { normalizeCode, describeProjects, type PairedUser } from '@/lib/pairing'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const url = $<HTMLInputElement>('url')
const key = $<HTMLInputElement>('key')
const replay = $<HTMLInputElement>('replay')
const hint = $<HTMLElement>('hint')
const code = $<HTMLInputElement>('code')
const pairHint = $<HTMLElement>('pairHint')

const myVersion = chrome.runtime.getManifest().version
$('ver').textContent = 'v' + myVersion

function showPaired(user: PairedUser | null, name: string): void {
  $('who').hidden = !name
  $('pairBox').hidden = !!name
  if (!name) return
  $('whoName').textContent = user?.name || name
  $('whoProjects').textContent = user ? describeProjects(user.projects) : ''
}

getConfig().then(async (c) => {
  void newerRelease(c.collectorUrl, myVersion).then((rel) => {
    if (!rel) return
    const a = $<HTMLAnchorElement>('upd')
    a.href = rel.url
    a.textContent = `⬆ Новая версия ${rel.version} — скачать`
    a.title = rel.notes.join('\n')
    a.style.display = 'block'
  })
  url.value = c.collectorUrl
  key.value = c.ingestKey
  replay.checked = c.recordReplay
  showPaired(null, c.browserName)
  if (!c.browserToken) return
  // Ask the board who this browser is NOW: the owner may have changed its projects or switched it off.
  try {
    const r = await fetch(`${c.collectorUrl}/api/browser/pair`, { headers: { 'x-th-browser': c.browserToken } })
    const j = (await r.json()) as { ok: boolean; user?: PairedUser }
    if (j.ok && j.user) {
      await setConfig({ browserName: j.user.name })
      showPaired(j.user, j.user.name)
    } else if (r.status === 401) {
      await setConfig({ browserToken: '', browserName: '' })
      showPaired(null, '')
      pairHint.innerHTML = '<span class="err">Этот браузер отключён на доске — введите новый код.</span>'
    }
  } catch (e) {
    // Offline or the board is down: keep the pairing, just do not show projects.
    console.warn('[th] pairing check failed', e)
  }
})

$('pair').addEventListener('click', async () => {
  const c = await getConfig()
  const norm = normalizeCode(code.value)
  if (!norm) {
    pairHint.innerHTML = '<span class="err">Код — 8 букв и цифр, например K7PM-3QXR.</span>'
    return
  }
  pairHint.textContent = 'Подключаю…'
  try {
    const r = await fetch(`${c.collectorUrl}/api/browser/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: norm }),
    })
    const j = (await r.json()) as { ok: boolean; token?: string; user?: PairedUser; message?: string }
    if (!j.ok || !j.token || !j.user) {
      pairHint.innerHTML = `<span class="err">${j.message || 'Код не подошёл.'}</span>`
      return
    }
    await setConfig({ browserToken: j.token, browserName: j.user.name })
    pairHint.textContent = ''
    code.value = ''
    showPaired(j.user, j.user.name)
  } catch (e) {
    pairHint.innerHTML = `<span class="err">Нет связи с доской ${c.collectorUrl}: ${String((e as Error)?.message || e)}</span>`
  }
})

$('unpair').addEventListener('click', async () => {
  await setConfig({ browserToken: '', browserName: '' })
  showPaired(null, '')
})

$('save').addEventListener('click', async () => {
  await setConfig({
    collectorUrl: url.value.trim().replace(/\/+$/, '') || DEFAULTS.collectorUrl,
    ingestKey: key.value.trim() || DEFAULTS.ingestKey,
    recordReplay: replay.checked,
  })
  hint.innerHTML = 'Сохранено <span class="ok">✓</span> — перезагрузите открытые вкладки, чтобы реплей включился'
})

$('capture').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'TH_CAPTURE' })
  window.close() // let the tab (and its overlay) take over
})

// The standalone editor window: captures the active tab and opens the report in a window the site under test
// cannot disturb. The popup closes immediately — it would be dismissed by the new window's focus anyway.
$('editor').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'TH_EDITOR_OPEN', fresh: true })
  window.close()
})
