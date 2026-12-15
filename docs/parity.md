# Возможности окна замечания

Сравнение восстановлено по исходному коду в этой ветке. Колонка «После» указывает на код реализации. Пути без каталогов отсчитываются от `packages/core/src/feedback/`.

Один и тот же `mountFeedback` вызывается из `apps/extension/entrypoints/content.ts:49`, `apps/extension/entrypoints/editor/main.ts:31` и `packages/embed/src/widget/editor.ts:81`.

| № | Возможность | Расширение до | Embed до | После (file:line) |
|---|---|---|---|---|
| 1 | Снимок видимой области при прокрутке | Снимок вкладки | Сдвигался фиксированный слой | `packages/embed/src/widget/screenshot.ts:16` |
| 2 | Скрытые панели и приватные поля | Видимые пиксели вкладки | Приватные поля | `packages/embed/src/widget/screenshot.ts:8` |
| 3 | Рамка, стрелка, карандаш | Да | Да | `tools.ts:14` |
| 4 | Овал | Да | Нет | `layout.ts:18` |
| 5 | Кадрирование с отменой | Да | Нет | `frames.ts:283`, `packages/core/src/annotator.ts:522` |
| 6 | Текст и три размера | Да | Нет | `tools.ts:76` |
| 7 | Ластик с изменяемым радиусом | Да | Нет | `packages/core/src/annotator.ts:288` |
| 8 | Клавиши 1–7 и R A O P C T E | Да | Нет | `layout.ts:18` |
| 9 | Выбор и запоминание раскладки | Да | Нет | `tools.ts:164`, `packages/embed/src/widget/storage.ts:60` |
| 10 | Отмена и возврат, Q/R, Ctrl+Z/Y | Да | Только отмена | `layout.ts:28`, `tools.ts:201` |
| 11 | Очистка Shift+Del | Да | Нет | `tools.ts:201` |
| 12 | Палитра, F и Shift+F | Да | Нет | `tools.ts:119`, `layout.ts:13` |
| 13 | Толщина Z/X/M или 1/2/3 | Да | Нет | `layout.ts:23`, `tools.ts:125` |
| 14 | Подсказка по клавише ? | В оверлее | Нет | `tools.ts:164` |
| 15 | Изоляция ввода от сайта | Да | Да | `keys.ts:64` |
| 16 | Ctrl+Enter для отправки | Да | Нет | `tools.ts:201`, `index.ts:303` |
| 17 | Esc сохраняет и сворачивает | В оверлее | Удалял работу | `index.ts:175` |
| 18 | Черновик, восстановление, удаление | По origin | До закрытия | `draft.ts:110`, `packages/embed/src/widget/storage.ts:6` |
| 19 | Тип замечания | Всегда bug | Всегда bug | `view.ts:269`, `apps/web/app/api/embed/ingest/route.ts:43` |
| 20 | Пересъёмка с сохранением заметки | Да | Только повтор при ошибке | `index.ts:230`, `session.ts:11` |
| 21 | Отдельное окно | Да | Нет | `index.ts:209` |
| 22 | Счётчики сети, шагов, консоли и ошибок | Да | Сбор без счётчика | `index.ts:87` |
| 23 | Элементы страницы под пометками | Да | Да | `index.ts:119`, `targets.ts:4` |
| 24 | Запись репро и предупреждение об отсутствии записи | Да | Нет | `clips.ts:52`, `packages/embed/src/widget/video.ts:7` |
| 25 | Предпросмотр, границы отрезка, исключение видео | В оверлее | Нет | `clips.ts:155` |
| 26 | До десяти вложений, вставка, файлы и перетаскивание | В окне | Нет | `frames.ts:95`, `frames.ts:247` |
| 27 | Отдельная разметка, подписи и порядок вложений | В окне | Нет | `frames.ts:140`, `frames.ts:303` |
| 28 | Видео и кадры для агента | Да | Нет | `packages/embed/src/widget/report.ts:15`, `apps/web/app/api/embed/ingest/route.ts:44` |
| 29 | RU, EN, HU и локализованные отказы | RU, частично EN | Да | `labels.ts:1`, `packages/embed/src/widget/labels.ts:206`, `packages/embed/src/widget/editor.ts:50` |
| 30 | Одноразовый пропуск и повтор после отказа | Своя авторизация | Да | `packages/embed/src/widget/index.ts:79`, `packages/embed/src/widget/passClient.ts:29` |

В расширении остаются собственные механизмы захвата вкладки и фонового DOM-повтора rrweb. Embed записывает видео только по действию пользователя и хранит черновики раздельно для каждого сайта и пользователя.
