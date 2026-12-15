'use client'

import { useState, type FormEvent } from 'react'
import type { EmbedSite, Project } from '@th/db'
import Button from '@/components/ui/Button'
import SectionHeader from '@/components/ui/SectionHeader'
import s from './sites.module.css'

type Choice = Pick<Project, 'id' | 'name'>
type Reveal = { site: EmbedSite; secret: string }
type Action = 'create' | 'save' | 'rotate' | 'revoke'

function Setup({ site, secret, close }: Reveal & { close: () => void }) {
  const script = `<script src="${location.origin}/embed.js" data-site="${site.id}" data-pass-url="/api/huester-pass"></script>`
  const server = `import { mintPassToken } from '@th/embed/server'
import { auth } from '@/auth'

export async function GET() {
  const user = (await auth())?.user
  if (!user?.id || !user.canReport) return new Response(null, { status: 401 })
  const token = mintPassToken(process.env.HUESTER_SECRET!, {
    site: '${site.id}', sub: String(user.id), name: user.name ?? undefined, trust: 'tester'
  })
  return Response.json({ token }, { headers: { 'Cache-Control': 'private, no-store' } })
}`
  return (
    <section className={s.setup} aria-label="Подключение сайта">
      <h3>Подключение · {site.name}</h3>
      <p>Скопируйте секрет сейчас. Он виден один раз. Сохраните его как <code>HUESTER_SECRET</code> только на сервере сайта.</p>
      <pre className={s.secret}>{secret}</pre>
      <strong>1. Сервер сайта · Next.js</strong>
      <p>В <code>app/api/huester-pass/route.ts</code> подключите свою сессию и проверку права на отправку. В примере всем допущенным выдан уровень тестировщика.</p>
      <pre>{server}</pre>
      <strong>2. Страница сайта</strong>
      <p>Поставьте скрипт в <code>&lt;head&gt;</code> перед скриптами сайта, чтобы поймать ранние ошибки.</p>
      <pre>{script}</pre>
      <p>Войдите на сайт с нужными правами и нажмите <kbd>Ctrl + Shift + Y</kbd>.</p>
      <Button variant="primary" onClick={close}>Секрет сохранён, скрыть</Button>
    </section>
  )
}

function SiteForm({ site, projects, busy, save, cancel }: {
  site?: EmbedSite
  projects: Choice[]
  busy: boolean
  save: (body: object) => void
  cancel: () => void
}) {
  const [selected, setSelected] = useState(site?.projects ?? [])
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const origins = String(form.get('origins')).split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    save({ name: form.get('name'), origins, projects: selected })
  }
  return (
    <form className={s.form} onSubmit={submit}>
      <h3>{site ? 'Настройки сайта' : 'Добавить сайт'}</h3>
      <label>Название
        <input required name="name" maxLength={80} defaultValue={site?.name} placeholder="Магазин" />
      </label>
      <label>Адреса · по одному в строке, без пути и последнего слеша
        <textarea required name="origins" rows={3} defaultValue={site?.origins.join('\n')} placeholder="https://erental.hu" />
      </label>
      <fieldset>
        <legend>Проекты · первый отмеченный принимает замечания по умолчанию</legend>
        <div className={s.row}>
          {projects.map(({ id, name }) => (
            <label key={id} className={s.project}>
              <input type="checkbox" checked={selected.includes(id)} onChange={(e) =>
                setSelected(e.target.checked ? [...selected, id] : selected.filter((p) => p !== id))} />
              {name}{selected[0] === id && <em>по умолчанию</em>}
            </label>
          ))}
        </div>
      </fieldset>
      <div className={s.row}>
        <Button type="submit" variant="primary" disabled={busy || !selected.length}>{site ? 'Сохранить' : 'Добавить и выдать секрет'}</Button>
        <Button variant="quiet" disabled={busy} onClick={cancel}>Отмена</Button>
      </div>
    </form>
  )
}

export default function SiteManager({ initial, projects }: { initial: EmbedSite[]; projects: Choice[] }) {
  const [sites, setSites] = useState(initial)
  const [editing, setEditing] = useState<string | null>(null)
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const names = new Map(projects.map((p) => [p.id, p.name]))
  const active = sites.filter((site) => !site.revokedAt)
  const edit = (id: string | null) => { setError(''); setEditing(id) }

  async function change(action: Action, id?: string, body?: object) {
    if (busy) return
    if (action === 'rotate' && !confirm('Старый секрет и все выданные пропуска перестанут действовать. Перевыпустить секрет?')) return
    if (action === 'revoke' && !confirm('Отозвать доступ сайта навсегда? Замечания останутся на доске.')) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/embed/sites' + (id ? '/' + id : ''), {
        method: action === 'save' ? 'PATCH' : action === 'revoke' ? 'DELETE' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(action === 'rotate' ? { op: 'rotate' } : body),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(res.status === 401 ? 'Сессия истекла. Войдите заново.' : data.message || data.error)
      setSites((old) => id ? old.map((item) => item.id === id ? data.site : item) : [data.site, ...old])
      setEditing(null)
      if (data.secret) {
        setReveal({ site: data.site, secret: data.secret })
        window.scrollTo(0, 0)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить сайт.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={s.manager}>
      <SectionHeader title="Сайты" count={active.length} countTone="neutral" lead actions={
        <Button variant="primary" disabled={!projects.length || editing !== null || busy || !!reveal} onClick={() => edit('new')}>Добавить сайт</Button>
      } />
      <p className={s.lead}>Замечания со скриншотом без расширения. Сайт выдаёт пропуск вошедшему пользователю, а вы выбираете адреса и доступные проекты.</p>
      {!projects.length && <p>Сначала <a href="/setup">создайте проект</a>.</p>}
      {reveal && <Setup {...reveal} close={() => setReveal(null)} />}
      {editing === 'new' && <SiteForm projects={projects} busy={busy} save={(body) => change('create', undefined, body)} cancel={() => edit(null)} />}
      {error && <p role="alert" className={s.error}>{error}</p>}
      {sites.map((site) => (
        <article className={s.card} key={site.id}>
          <div className={s.row}>
            <h3>{site.name}</h3>
            {site.revokedAt && <span className={s.error}>Доступ отозван</span>}
          </div>
          <code>{site.id}</code>
          {editing === site.id ? (
            <SiteForm site={site} projects={projects} busy={busy} save={(body) => change('save', site.id, body)} cancel={() => edit(null)} />
          ) : (
            <>
              <div>{site.origins.join(' · ')}</div>
              <div className={s.row}>
                {site.projects.map((id, i) => <span className={s.project} key={id}>{names.get(id) ?? id}{i === 0 && <em>по умолчанию</em>}</span>)}
              </div>
              {!site.revokedAt && !reveal && editing === null && (
                <div className={s.row}>
                  <Button disabled={busy} onClick={() => edit(site.id)}>Изменить</Button>
                  <Button disabled={busy} variant="quiet" onClick={() => change('rotate', site.id)}>Перевыпустить секрет</Button>
                  <Button disabled={busy} variant="danger" onClick={() => change('revoke', site.id)}>Отозвать</Button>
                </div>
              )}
            </>
          )}
        </article>
      ))}
    </div>
  )
}
