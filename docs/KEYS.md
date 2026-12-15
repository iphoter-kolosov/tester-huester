# KEYS — карта доступов tester-huester (значений здесь нет)

| Что | Где лежит | Чем проверить | Что сломается без него | Кто выдаёт |
|---|---|---|---|---|
| Пароль панели доски (вход владельца) | хранилище хаба; у агента — `~/.th-dash.json` (0600) | `POST https://qa.ihor.work/api/session` → 200 | робот не заводит сайты и браузеры | владелец, действие хаба `th-dash-agent-key` |
| Ключ делегата владельца (`x-th-owner-delegate`) | `.env` доски на hermes (`OWNER_DELEGATE_KEY`), копия у хаба | решение verified/rejected по тикету проходит | хаб не принимает/возвращает работу от имени владельца | действие `th-owner-delegate` |
| Секрет сайта Embed «eRENTAL — стенд» (`site_z6jscz7a3xwaxwc4`) | хранилище хаба `huester-embed-erental-stage`; в проекте eRENTAL — `HUESTER_EMBED_SECRET` | `/api/huester-pass` стенда отдаёт пропуск, замечание доходит (200) | окно Хуестера на стенде eRENTAL не открывается | экран https://qa.ihor.work/sites (перевыпуск там же) |
| Пропуска владельца `tho_…` (расширение) | `chrome.storage.local.ownerToken` в браузере владельца; на доске только хеш | замечание из расширения получает автора `owner` | замечания владельца приходят как `guest:…`, без силы приказа | https://qa.ihor.work/extension/owner (выдать/отозвать) |
| Ключи сбора/чтения проектов (`th…`, `thr_…`) | база доски; у хаба — `qa-boards.json` | `GET /api/reports` с `x-project-key` → 200 | агенты не видят доску проекта | https://qa.ihor.work/agents/connect |

Секретов НЕТ: в архиве расширения (демо-ключ `th_demo_key_0001` гасится 22.12.2026 12:00), в `embed.js`, в git.
