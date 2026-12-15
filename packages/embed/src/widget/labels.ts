const messages = {
  ru: {
    title: 'Замечание', note: 'Что пошло не так?', send: 'Отправить', cancel: 'Отмена', sent: 'Отправлено · №',
    rect: 'Рамка', arrow: 'Стрелка', draw: 'Карандаш', undo: 'Убрать пометку', loading: 'Делаем снимок…',
    failed: 'Не удалось сделать снимок', retry: 'Повторить', access: 'Нет пропуска. Проверьте вход на сайт.',
    changed: 'Страница изменилась. Сделайте новый снимок.',
    sendFailed: 'Не удалось отправить: нет связи с сервером замечаний. Проверьте интернет и повторите.',
  },
  en: {
    title: 'Feedback', note: 'What went wrong?', send: 'Send', cancel: 'Cancel', sent: 'Sent · #',
    rect: 'Rectangle', arrow: 'Arrow', draw: 'Pen', undo: 'Undo', loading: 'Taking a screenshot…',
    failed: 'Screenshot failed', retry: 'Retry', access: 'No pass. Check that you are signed in.',
    changed: 'The page changed. Take a new screenshot.',
    sendFailed: 'Could not send: no connection to the QA server. Check your internet and try again.',
  },
  hu: {
    title: 'Észrevétel', note: 'Mi történt?', send: 'Küldés', cancel: 'Mégse', sent: 'Elküldve · #',
    rect: 'Keret', arrow: 'Nyíl', draw: 'Ceruza', undo: 'Visszavonás', loading: 'Képernyőkép készítése…',
    failed: 'Nem sikerült képernyőképet készíteni', retry: 'Újra', access: 'Nincs engedély. Ellenőrizze a bejelentkezést.',
    changed: 'Az oldal megváltozott. Készítsen új képernyőképet.',
    sendFailed: 'Nem sikerült elküldeni: nincs kapcsolat a QA-szerverrel. Ellenőrizze az internetet, és próbálja újra.',
  },
}

export type Labels = typeof messages.en
export function labels(lang: string): Labels {
  const code = lang.toLowerCase().split('-')[0]
  return code === 'ru' || code === 'hu' ? messages[code] : messages.en
}
