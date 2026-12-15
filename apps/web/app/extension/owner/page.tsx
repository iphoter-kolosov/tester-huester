import { redirect } from 'next/navigation'
import { repo } from '@th/db'
import { isAuthConfigured, isAuthed } from '@/lib/auth'
import Shell from '@/components/shell/Shell'
import OwnerDevices from './OwnerDevices'

export const dynamic = 'force-dynamic'

export default async function OwnerPage() {
  if (!isAuthConfigured()) return <main className="wrap">Чтобы подключить расширение владельца, настройте вход на доску.</main>
  if (!(await isAuthed())) redirect('/login?next=/extension/owner')
  return (
    <Shell active="browsers">
      <main className="wrap" style={{ maxWidth: 700 }}>
        <h1 className="h1">Расширение владельца</h1>
        <p>Замечания из этого профиля браузера будут подписаны вашим именем. Подключайте только свой личный профиль.</p>
        <OwnerDevices initial={repo.listOwnerTokens()} />
        <p>Для тестировщика выдайте <a href="/browsers">одноразовый код браузера</a>.</p>
      </main>
    </Shell>
  )
}
