// Куда вообще можно попасть из панели. Список закрытый: если пункта нет здесь — его нет и в рельсе, и
// экран, который добавит себе ссылку мимо этого файла, окажется местом, откуда не видно, где ты находишься.

export const ROUTE_MINE = '/'
export const ROUTE_MANAGER = '/manager'
export const ROUTE_TICKETS = '/tickets'
export const ROUTE_AGENTS = '/agents'
export const ROUTE_STATS = '/stats'
export const ROUTE_SETUP = '/setup'
export const ROUTE_CONNECT = '/agents/connect'
export const ROUTE_BROWSERS = '/browsers'
export const ROUTE_SITES = '/sites'

export type NavKey = 'mine' | 'manager' | 'tickets' | 'agents' | 'stats' | 'browsers' | 'sites' | 'setup'

export type NavItem = {
  key: NavKey
  href: string
  label: string
  hint: string
  /** Какой цифрой подписан пункт. `attention` — единственный тон «это ждёт тебя». */
  countTone: 'attention' | 'neutral' | 'none'
}

export const NAV: readonly NavItem[] = [
  { key: 'mine', href: ROUTE_MINE, label: 'Мой ход', hint: 'Что ждёт вашего слова прямо сейчас', countTone: 'attention' },
  // Без цифры на рельсе намеренно: план раскладки считается по всей доске и стоит дорого, а менеджер —
  // экран, который открывают за раскладкой, а не по горящему счётчику. Единственная цифра, которой стоит
  // гореть рядом, — очередь приёмки на «Моём ходе».
  { key: 'manager', href: ROUTE_MANAGER, label: 'Менеджер', hint: 'Кому что раздать — менеджер предлагает, решаете вы', countTone: 'none' },
  { key: 'tickets', href: ROUTE_TICKETS, label: 'Тикеты', hint: 'Вся доска: фильтры, архив, поиск по работе', countTone: 'neutral' },
  { key: 'agents', href: ROUTE_AGENTS, label: 'Агенты', hint: 'Кто работает доску и кто на связи', countTone: 'neutral' },
  // Диагностический экран без цифры на рельсе: аналитику открывают за ответом, а не по счётчику, и лишнее число
  // рядом с «Моим ходом» размывало бы единственную цифру, которой стоит гореть.
  { key: 'stats', href: ROUTE_STATS, label: 'Статистика', hint: 'Здоровье агентов, заторы, поток и здоровье системы', countTone: 'none' },
  // Чьи браузеры шлют замечания и в какие проекты. Цифры нет: экран открывают, когда добавляют человека.
  { key: 'browsers', href: ROUTE_BROWSERS, label: 'Браузеры', hint: 'Кто снимает замечания и в какие проекты они идут', countTone: 'none' },
  { key: 'sites', href: ROUTE_SITES, label: 'Сайты', hint: 'Где можно отправлять замечания без расширения', countTone: 'none' },
]

// Настройка живёт отдельно и внизу: ключи и проекты нужны примерно дважды в месяц, а места на главном
// экране занимали столько, что первый тикет начинался ниже середины первого экрана.
export const SETUP: NavItem = {
  key: 'setup',
  href: ROUTE_SETUP,
  label: 'Настройка',
  hint: 'Проекты, ключи, подключение агента',
  countTone: 'none',
}
