const labels = {
  ru: {
    connectText: 'Расширение не подключено: подключите код браузера или войдите на доску как владелец',
    browsersLink: 'Коды браузеров', ownerLink: 'Войти как владелец', owner: 'Владелец', manage: 'Управление пропусками',
    pairText: 'Введите одноразовый код из 8 букв и цифр. Код действует 24 часа.',
    pair: 'Подключить', browserLabel: 'Браузер', unpair: 'Отключить этот браузер',
    capture: '📸 Снять замечание', editor: '⇗ Редактор в окне', shortcuts: 'Ctrl+Shift+Y — снимок · Ctrl+Shift+U — редактор',
    settings: 'Настройки доски', boardUrl: 'Адрес доски', keyLabel: 'Ключ проекта (необязательно)',
    replayText: 'Запись реплея за последние 2 мин, ввод скрыт', save: 'Сохранить', saved: 'Сохранено ✓ Обновите вкладки для записи реплея.',
    update: 'Новая версия', download: 'скачать', revoked: 'Браузер отключён. Введите новый код.',
    badCode: 'Код не подошёл. Проверьте 8 знаков или попросите новый код.', connecting: 'Подключаю…',
    offline: 'Нет связи с доской.', invalid: 'Укажите адрес доски с http:// или https://.',
    projects: 'Проекты', none: 'Нет доступных проектов. Напишите владельцу доски.',
  },
  en: {
    connectText: 'Extension disconnected. Enter a browser code or sign in to the board as the owner.',
    browsersLink: 'Browser codes', ownerLink: 'Sign in as owner', owner: 'Owner', manage: 'Manage passes',
    pairText: 'Enter the 8-character single-use code. It expires after 24 hours.',
    pair: 'Connect', browserLabel: 'Browser', unpair: 'Disconnect this browser',
    capture: '📸 Capture', editor: '⇗ Open editor', shortcuts: 'Ctrl+Shift+Y — capture · Ctrl+Shift+U — editor',
    settings: 'Board settings', boardUrl: 'Board URL', keyLabel: 'Project key (optional)',
    replayText: 'Record the last 2 minutes, hide input', save: 'Save', saved: 'Saved ✓ Reload tabs to record replays.',
    update: 'New version', download: 'download', revoked: 'Browser disconnected. Enter a new code.',
    badCode: 'Check the 8 characters or ask for a new code.', connecting: 'Connecting…',
    offline: 'Board unavailable.', invalid: 'Enter an http:// or https:// board URL.',
    projects: 'Projects', none: 'No projects available. Contact the board owner.',
  },
  hu: {
    connectText: 'A bővítmény nincs csatlakoztatva. Adja meg a böngésző kódját, vagy lépjen be a táblára tulajdonosként.',
    browsersLink: 'Böngészőkódok', ownerLink: 'Tulajdonosi belépés', owner: 'Tulajdonos', manage: 'Engedélyek kezelése',
    pairText: 'Adja meg a 8 karakteres, egyszer használható kódot. A kód 24 óráig érvényes.',
    pair: 'Csatlakozás', browserLabel: 'Böngésző', unpair: 'Böngésző leválasztása',
    capture: '📸 Rögzítés', editor: '⇗ Szerkesztő megnyitása', shortcuts: 'Ctrl+Shift+Y — felvétel · Ctrl+Shift+U — szerkesztő',
    settings: 'Tábla beállításai', boardUrl: 'A tábla címe', keyLabel: 'Projektkulcs (opcionális)',
    replayText: 'Az utolsó 2 perc rögzítése rejtett bevitellel', save: 'Mentés', saved: 'Mentve ✓ A rögzítéshez frissítse a lapokat.',
    update: 'Új verzió', download: 'letöltés', revoked: 'A böngészőt leválasztották. Adjon meg új kódot.',
    badCode: 'Ellenőrizze a 8 karaktert, vagy kérjen új kódot.', connecting: 'Csatlakozás…',
    offline: 'A tábla nem érhető el.', invalid: 'Adjon meg http:// vagy https:// kezdetű címet.',
    projects: 'Projektek', none: 'Nincs elérhető projekt. Forduljon a tábla tulajdonosához.',
  },
}
const lang = chrome.i18n.getUILanguage().split('-')[0]
document.documentElement.lang = lang === 'hu' || lang === 'en' ? lang : 'ru'
export const text = labels[lang === 'hu' || lang === 'en' ? lang : 'ru']
