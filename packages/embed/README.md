# Хуестер Embed

Добавьте сайт в разделе **Сайты** на доске. Укажите точные адреса вместе со схемой и нестандартным портом, без пути и последнего слеша. Первый отмеченный проект станет основным. Сохраните выданный секрет в серверной переменной `HUESTER_SECRET`, идентификатор сайта в `HUESTER_SITE`. После закрытия окна секрет можно только перевыпустить.

Пакет `@th/embed/server` использует встроенный `node:crypto`. В этом монорепозитории он доступен через workspace. Для другого проекта подготовьте архив командой `pnpm --filter @th/embed pack` и установите его в серверном приложении. Публикация в npm для этого не нужна.

## Выдача пропуска

Подключите проверку сессии своего сайта. В обоих примерах `canReport` — проверенное на сервере право пользователя отправлять замечания. Выдавайте `staff` только сотрудникам. Не берите роль, личность или список проектов из запроса браузера. Каждый запрос должен получить новый пропуск, включая повторную отправку после ошибки.

### Next.js App Router · app/api/huester-pass/route.ts

```ts
import { mintPassToken } from '@th/embed/server'
import { auth } from '@/auth'

export async function GET() {
  const user = (await auth())?.user
  if (!user?.id || !user.canReport) return new Response(null, { status: 401 })
  const token = mintPassToken(process.env.HUESTER_SECRET!, {
    site: process.env.HUESTER_SITE!, sub: String(user.id), name: user.name ?? undefined, trust: 'tester',
  })
  return Response.json({ token }, { headers: { 'Cache-Control': 'private, no-store' } })
}
```

### Express · после middleware сессии

```js
import { mintPassToken } from '@th/embed/server'

app.get('/api/huester-pass', (req, res) => {
  const user = req.user
  if (!user?.id || !user.canReport) return res.sendStatus(401)
  const token = mintPassToken(process.env.HUESTER_SECRET, {
    site: process.env.HUESTER_SITE, sub: String(user.id), name: user.name ?? undefined, trust: 'customer',
  })
  res.set('Cache-Control', 'private, no-store').json({ token })
})
```

`trust` принимает `staff`, `tester` или `customer`. Время `iat` и `exp` задаётся в секундах Unix. `ttlSec` от 1 до 600 секунд, по умолчанию 600. Необязательный массив `projects` сужает набор проектов сайта. Доска выбирает первый разрешённый проект в порядке сайта, если запрос не указал разрешённый проект. Пустое пересечение даёт 403.

## Вставка на страницу

Скопируйте строку со страницы `/sites`. Рекомендуем ставить скрипт в `<head>` без `async`, чтобы ловить ранние ошибки.

```html
<script src="https://qa.ihor.work/embed.js" data-site="ID_ИЗ_РАЗДЕЛА_САЙТЫ"
  data-pass-url="/api/huester-pass" data-hotkey="ctrl+shift+y" data-button="off" data-lang="ru"></script>
```

Только `data-site` обязателен. Без `data-lang` язык выбирается по браузеру (ru/en/hu). Для видимой кнопки задайте `data-button="on"`. Для страницы с CSP разрешите домен доски в `script-src` и `connect-src`, а также изображения `data:`. Скриншот создаётся из DOM. Чужие iframe, защищённые шрифты или canvas могут отображаться иначе. Атрибут `data-huester-private` исключает участок из снимка. Не записывайте секреты в консоль и видимый текст страницы.

Если основной скрипт загружается позже или с `async`, поставьте `<script src="https://qa.ihor.work/embed-early.js"></script>` в начале `<head>` перед кодом сайта. Он передаст виджету ошибки, возникшие до запуска `embed.js`. Вызовы консоли до обоих скриптов восстановить нельзя.

До получения пропуска в памяти страницы остаются только последние 100 вызовов `console.error` и `console.warn`, необработанных ошибок и отклонений промисов. Через 60 секунд после отказа буфер очищается и перехват снимается. Отдельный ранний скрипт также отключается через 60 секунд, если основной не загрузился. Без пропуска виджет ничего не отправляет, не записывает сеть и действия и не включает горячую клавишу.

Пропуск обновляется за минуту до истечения и после успешной отправки. При ответе 401, 403 или 409 виджет один раз запрашивает новый пропуск и повторяет отправку от того же пользователя. При ошибке черновик остаётся в окне. При успехе номер замечания виден в углу четыре секунды. При отзыве сайт сразу теряет право отправки. Перевыпуск аннулирует уже выданные пропуска. Тело запроса ограничено 12 МиБ, заголовок Origin должен совпасть с адресом сайта.

## Разработка

`pnpm --filter @th/embed widget` пишет самостоятельный `embed.js` и необязательный `embed-early.js` в `apps/web/public`. Эту же операцию выполняют скрипты dev и build доски. Генератор отклоняет rrweb и размер свыше 150 КиБ gzip. Точечные проверки пропусков запускаются командой `pnpm --filter @th/embed test`, проверка маршрутов на временной SQLite — `pnpm --filter @th/web embed-e2e`.

Для проверки в Chromium выполните `pnpm --filter @th/web exec playwright install chromium` или укажите путь к установленному браузеру в `CHROMIUM_PATH`. Команда `pnpm --filter @th/web embed-browser-e2e` запустит доску и сайт на двух локальных портах с временной SQLite. Без браузера повторную отправку можно проверить командой `pnpm --filter @th/web exec tsx scripts/embed-submit.test.mts`.
