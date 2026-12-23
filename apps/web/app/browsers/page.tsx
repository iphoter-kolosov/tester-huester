import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { repo, PAIR_CODE_TTL_MS, type BrowserUser, type Project } from '@th/db'
import Shell from '@/components/shell/Shell'
import { ROUTE_BROWSERS } from '@/components/shell/nav'
import Button from '@/components/ui/Button'
import SectionHeader from '@/components/ui/SectionHeader'
import { isAuthed } from '@/lib/auth'
import { ago, exact } from '@/lib/time'
import s from './browsers.module.css'

export const dynamic = 'force-dynamic'

// Экран владельца: чьи браузеры шлют замечания и в какие проекты они попадают. Человек ставит расширение
// (страница /extension), вводит код отсюда — и его замечания идут только в отмеченные проекты: первый отмеченный —
// доска по умолчанию, а разводящий хаба переносит замечание только между отмеченными.

const ROUTE_INSTALL = '/extension'
const MAX_NAME = 80
// Без отмеченного проекта приём отклоняет замечания этого браузера (no_projects) — говорим об этом на карточке,
// а не тогда, когда человек уже снял баг и не смог его отправить.
const FIRST_DEFAULT_HINT = 'Отметьте хотя бы один проект — без него замечания этого браузера не принимаются.'

function projectsFrom(form: FormData): string[] {
  return form.getAll('project').map(String)
}

async function createUser(form: FormData) {
  'use server'
  if (!(await isAuthed())) return
  const name = String(form.get('name') || '').trim().slice(0, MAX_NAME)
  if (!name) return
  repo.createBrowserUser(name, projectsFrom(form))
  revalidatePath(ROUTE_BROWSERS)
}

// Кнопка несёт своё действие (formAction), а не name="op": при работе скриптов React отправлял форму без
// нажатой кнопки, и «Новый код» молча выполнял «Сохранить» (23.12.2026, код для Alex не выпускался).
async function runUser(form: FormData, op: string) {
  if (!(await isAuthed())) return
  const id = String(form.get('id') || '')
  if (op === 'delete') repo.deleteBrowserUser(id)
  else if (op === 'code') repo.updateBrowserUser(id, { newCode: true })
  else if (op === 'revoke') repo.updateBrowserUser(id, { revokeBrowsers: true })
  else if (op === 'off') repo.updateBrowserUser(id, { active: false })
  else if (op === 'on') repo.updateBrowserUser(id, { active: true })
  else repo.updateBrowserUser(id, { name: String(form.get('name') || ''), projects: projectsFrom(form) })
  revalidatePath(ROUTE_BROWSERS)
}
async function saveUser(form: FormData) { 'use server'; await runUser(form, 'save') }
async function codeUser(form: FormData) { 'use server'; await runUser(form, 'code') }
async function revokeUser(form: FormData) { 'use server'; await runUser(form, 'revoke') }
async function offUser(form: FormData) { 'use server'; await runUser(form, 'off') }
async function onUser(form: FormData) { 'use server'; await runUser(form, 'on') }
async function deleteUser(form: FormData) { 'use server'; await runUser(form, 'delete') }

const showCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`

function CodeBlock({ u }: { u: BrowserUser }) {
  const live = u.pairCode && u.pairExpires && u.pairExpires > Date.now()
  if (!live) {
    return (
      <div className={s.code}>
        <span className={s.codeLabel}>Код подключения</span>
        <span className={s.codeDead}>недействителен — выпустите новый</span>
      </div>
    )
  }
  return (
    <div className={s.code}>
      <span className={s.codeLabel}>Код подключения</span>
      <span className={s.codeValue} data-testid="pair-code">{showCode(u.pairCode!)}</span>
      <span className={s.codeMeta}>действует до {exact(u.pairExpires!)}</span>
    </div>
  )
}

function UserCard({ u, projects }: { u: BrowserUser; projects: Project[] }) {
  const first = u.projects[0]
  return (
    <article className={s.card} data-off={!u.active || undefined}>
      <form action={saveUser} className={s.cardForm}>
        <input type="hidden" name="id" value={u.id} />
        <header className={s.cardHead}>
          <input className={s.name} name="name" defaultValue={u.name} maxLength={MAX_NAME} aria-label="Имя" />
          <span className={s.badges}>
            {!u.active && <span className={s.off}>выключен</span>}
            <span title="Сколько браузеров подключено у человека">🧭 {u.browsers} {u.browsers === 1 ? 'браузер' : 'браузеров'}</span>
            <span title="Сколько замечаний прислал">📝 {u.reports}</span>
            <span title={u.lastSeen ? exact(u.lastSeen) : ''}>{u.lastSeen ? `был ${ago(u.lastSeen)}` : 'ещё не подключался'}</span>
          </span>
        </header>
        <CodeBlock u={u} />
        <fieldset className={s.projects}>
          <legend>Куда идут его замечания</legend>
          {projects.map((p) => (
            <label key={p.id} className={s.proj}>
              <input type="checkbox" name="project" value={p.id} defaultChecked={u.projects.includes(p.id)} />
              <span>{p.name}</span>
              {p.id === first && <em className={s.def}>по умолчанию</em>}
            </label>
          ))}
        </fieldset>
        {!u.projects.length && <p className={s.warn}>{FIRST_DEFAULT_HINT}</p>}
        <div className={s.actions}>
          <Button variant="primary" type="submit" formAction={saveUser}>Сохранить</Button>
          <Button variant="ghost" type="submit" formAction={codeUser}>Новый код</Button>
          <Button variant="ghost" type="submit" formAction={revokeUser} disabled={!u.browsers}>Отключить браузеры</Button>
          <Button variant="quiet" type="submit" formAction={u.active ? offUser : onUser}>{u.active ? 'Выключить' : 'Включить'}</Button>
          <Button variant="danger" type="submit" formAction={deleteUser}>Удалить</Button>
        </div>
      </form>
    </article>
  )
}

export default async function Browsers() {
  if (!(await isAuthed())) redirect('/login')
  const users = repo.listBrowserUsers()
  const projects = repo.listProjects()
  const hours = Math.round(PAIR_CODE_TTL_MS / 3_600_000)
  return (
    <Shell active="browsers">
      <div className="wrap">
      <SectionHeader title="Браузеры" count={users.length} countTone="neutral" lead />
      <p className={s.lead}>
        Человек ставит расширение по <a href={ROUTE_INSTALL} target="_blank" rel="noopener">инструкции</a>, вводит код
        отсюда — и его замечания попадают только в отмеченные проекты. Первый отмеченный — доска по умолчанию; Хуестер
        переносит замечание только между отмеченными. Код одноразовый и действует {hours} часа. Для каждого браузера выпустите новый код.
      </p>
      <p><a href="/extension/owner">Подключить своё расширение как владельца</a></p>
      <div className={s.list}>
        {users.map((u) => <UserCard key={u.id} u={u} projects={projects} />)}
      </div>
      <form action={createUser} className={s.create}>
        <h3>Добавить человека</h3>
        <input className={s.name} name="name" placeholder="Имя человека" maxLength={MAX_NAME} required />
        <fieldset className={s.projects}>
          <legend>Его проекты</legend>
          {projects.map((p) => (
            <label key={p.id} className={s.proj}>
              <input type="checkbox" name="project" value={p.id} />
              <span>{p.name}</span>
            </label>
          ))}
        </fieldset>
        <Button variant="primary" type="submit">Добавить и выдать код</Button>
      </form>
      </div>
    </Shell>
  )
}
