'use client'

import { useState } from 'react'
import Button from '@/components/ui/Button'

type Device = { id: string; label: string; createdAt: number; lastUsedAt: number | null; revokedAt: number | null }
const endpoint = '/api/extension/owner-token'
const date = (ms: number) => new Date(ms).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Budapest' })

// Wait for the matching content script before issuing a credential. Never send it to a child frame.
function exchange(type: string, expected: string, token?: string) {
  const nonce = crypto.randomUUID()
  return new Promise<void>((resolve, reject) => {
    function receive(event: MessageEvent) {
      if (event.source !== window || event.origin !== location.origin) return
      if (event.data?.type !== expected || event.data.nonce !== nonce) return
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      resolve()
    }
    const timer = setTimeout(() => {
      window.removeEventListener('message', receive)
      reject(new Error('Расширение не ответило. Установите версию 0.3.1 или новее, проверьте адрес доски и обновите страницу.'))
    }, 3500)
    window.addEventListener('message', receive)
    window.postMessage({ type, nonce, token }, location.origin)
  })
}

export default function OwnerDevices({ initial }: { initial: Device[] }) {
  const [devices, setDevices] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function change(id?: string) {
    setBusy(true)
    setMessage('')
    try {
      if (id) {
        const res = await fetch(endpoint + '?id=' + encodeURIComponent(id), { method: 'DELETE' })
        if (!res.ok) throw new Error('Не удалось отозвать пропуск. Обновите страницу.')
        setMessage('Пропуск отозван.')
      } else {
        await exchange('TH_OWNER_PING', 'TH_OWNER_READY')
        const res = await fetch(endpoint, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ label: 'tester-huester · ' + navigator.platform }),
        })
        if (!res.ok) throw new Error('Не удалось получить пропуск. Войдите на доску снова.')
        const { token } = await res.json()
        await exchange('TH_OWNER_TOKEN', 'TH_OWNER_CONNECTED', token)
        setMessage('Расширение подключено как владелец.')
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Нет связи с доской.')
    } finally {
      try {
        const res = await fetch(endpoint, { cache: 'no-store' })
        if (res.ok) setDevices((await res.json()).tokens)
      } catch {
        setMessage('Обновите страницу, чтобы проверить список подключений.')
      }
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="primary" disabled={busy} onClick={() => change()}>Подключить это расширение как владельца</Button>
      <p role="status">{message}</p>
      <h2>Пропуска</h2>
      <p>Если устройство больше не ваше, завершите на нём сеанс входа. Пока вход действует, расширение может получить новый пропуск.</p>
      {!devices.length && <p>Нет выданных пропусков.</p>}
      {devices.map((d) => (
        <div key={d.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
          <div>
            <strong>{d.label}</strong>
            <div>Выдан {date(d.createdAt)} · {d.lastUsedAt ? 'Последний запрос ' + date(d.lastUsedAt) : 'Ещё не использован'}</div>
          </div>
          {d.revokedAt ? <span>Отозван {date(d.revokedAt)}</span> :
            <Button disabled={busy} variant="danger" onClick={() => change(d.id)}>Отозвать</Button>}
        </div>
      ))}
    </>
  )
}
