import type { Metadata } from 'next'
import { latestRelease, LATEST_ZIP_PATH } from '@/lib/extensionRelease'
import s from './install.module.css'

export const dynamic = 'force-dynamic'

// Public install guide for the browser extension on Windows (Chrome and Brave). Read by a person who has never seen
// the board: it must work without any context — download, unpack, load, pair with the code, take the first note.

type Lang = 'ru' | 'en' | 'hu'
const ORDER: Lang[] = ['ru', 'en', 'hu']
const LABEL: Record<Lang, string> = { ru: 'RU', en: 'EN', hu: 'HU' }

type Step = { title: string; body: string[]; img?: string; alt?: string }
type Copy = {
  meta: string; kicker: string; title: string; lead: string; download: string; version: (v: string, d: string) => string
  browsersLine: string; steps: Step[]; updateTitle: string; update: string[]; troubleTitle: string; trouble: string[]
}

// Screenshots are taken from Chromium (the same extensions page Chrome and Brave share; Brave only differs in colour).
const IMG = '/extension/guide'

const COPY: Record<Lang, Copy> = {
  ru: {
    meta: 'Установка расширения tester-huester',
    kicker: 'tester-huester · расширение для Chrome и Brave · Windows',
    title: 'Как поставить расширение для замечаний — 5 минут',
    lead: 'Расширение снимает экран страницы с вашими пометками и отправляет замечание на доску. Нужен код подключения из 8 знаков — его даёт владелец доски.',
    download: 'Скачать расширение (.zip)',
    version: (v, d) => `версия ${v} · от ${d}`,
    browsersLine: 'Подходит для Google Chrome и Brave. Адрес страницы расширений: Chrome — chrome://extensions, Brave — brave://extensions.',
    steps: [
      { title: 'Скачайте и распакуйте архив', body: ['Нажмите «Скачать расширение» выше.', 'Откройте папку «Загрузки», щёлкните архив правой кнопкой → «Извлечь всё…».', 'Укажите постоянное место, например «Документы\\tester-huester», и нажмите «Извлечь». Эту папку не удаляйте: браузер берёт расширение из неё.'] },
      { title: 'Откройте страницу расширений и включите «Режим разработчика»', body: ['Скопируйте в адресную строку chrome://extensions (в Brave — brave://extensions) и нажмите Enter.', 'Справа вверху включите переключатель «Режим разработчика».'], img: `${IMG}/1-devmode.png`, alt: 'Переключатель «Режим разработчика» справа вверху' },
      { title: 'Нажмите «Загрузить распакованное» и выберите папку', body: ['Слева вверху появится кнопка «Загрузить распакованное расширение».', 'Выберите папку, куда распаковали архив (в ней лежит файл manifest.json), и нажмите «Выбор папки».', 'Появится карточка «tester-huester».'], img: `${IMG}/2-loaded.png`, alt: 'Карточка расширения tester-huester после загрузки' },
      { title: 'Закрепите значок 🐞 на панели', body: ['Нажмите значок пазла справа от адресной строки и булавку рядом с «tester-huester» — значок останется на виду.'] },
      { title: 'Введите код подключения', body: ['Нажмите на значок 🐞. В окне «Подключите браузер» введите код вида K7PM-3QXR и нажмите «Подключить».', 'Появится зелёная строка «Браузер: ваше имя ✓» и список проектов, куда пойдут ваши замечания.'], img: `${IMG}/3-pair.png`, alt: 'Окно расширения: ввод кода подключения' },
      { title: 'Снимите первое замечание', body: ['На любой странице нажмите Ctrl+Shift+Y (или значок 🐞 → «Снять замечание»).', 'Обведите место, напишите, что не так, и нажмите Send (или Ctrl+Enter). Готово — замечание на доске.'], img: `${IMG}/4-paired.png`, alt: 'Подключённый браузер с проектами' },
    ],
    updateTitle: 'Обновления',
    update: ['Когда выйдет новая версия, в окне расширения появится жёлтая кнопка «Новая версия — скачать».', 'Скачайте архив и распакуйте его в ту же папку с заменой файлов. Браузер подхватит новую версию сам в течение пары минут (или нажмите ⟳ на карточке расширения).'],
    troubleTitle: 'Если что-то не так',
    trouble: ['«Код не подошёл» — код одноразовый и действует 24 часа. Попросите новый.', '«Этот браузер отключён» — владелец доски отключил подключение; попросите новый код.', 'Расширение пропало после перезагрузки компьютера — папку с расширением удалили или переместили; распакуйте архив заново и загрузите папку ещё раз.', 'Предупреждение «Отключите расширения в режиме разработчика» — нажмите крестик, расширение продолжит работать.'],
  },
  en: {
    meta: 'Installing the tester-huester extension',
    kicker: 'tester-huester · extension for Chrome and Brave · Windows',
    title: 'Install the feedback extension in 5 minutes',
    lead: 'The extension captures the page with your marks and sends the note to the board. You need an 8-character pairing code from the board owner.',
    download: 'Download the extension (.zip)',
    version: (v, d) => `version ${v} · ${d}`,
    browsersLine: 'Works in Google Chrome and Brave. Extensions page: Chrome — chrome://extensions, Brave — brave://extensions.',
    steps: [
      { title: 'Download and unpack the archive', body: ['Click “Download the extension” above.', 'Open Downloads, right-click the archive → “Extract All…”.', 'Pick a permanent place such as “Documents\\tester-huester” and click “Extract”. Do not delete this folder: the browser loads the extension from it.'] },
      { title: 'Open the extensions page and turn on “Developer mode”', body: ['Paste chrome://extensions (in Brave — brave://extensions) into the address bar and press Enter.', 'Turn on the “Developer mode” switch in the top right corner.'], img: `${IMG}/1-devmode.png`, alt: 'Developer mode switch, top right' },
      { title: 'Click “Load unpacked” and choose the folder', body: ['A “Load unpacked” button appears at the top left.', 'Choose the folder you extracted (it contains manifest.json) and click “Select Folder”.', 'A “tester-huester” card appears.'], img: `${IMG}/2-loaded.png`, alt: 'tester-huester card after loading' },
      { title: 'Pin the 🐞 icon', body: ['Click the puzzle icon next to the address bar and the pin next to “tester-huester”.'] },
      { title: 'Enter the pairing code', body: ['Click the 🐞 icon. In “Connect this browser” type the code (like K7PM-3QXR) and click “Connect”.', 'A green line “Browser: your name ✓” shows the projects your notes go to.'], img: `${IMG}/3-pair.png`, alt: 'Extension popup: pairing code' },
      { title: 'Take your first note', body: ['On any page press Ctrl+Shift+Y (or 🐞 → “Capture”).', 'Circle the spot, write what is wrong and click “Send” (or Ctrl+Enter). Done — the note is on the board.'], img: `${IMG}/4-paired.png`, alt: 'Paired browser with its projects' },
    ],
    updateTitle: 'Updates',
    update: ['When a new version is out, the extension popup shows a yellow “New version — download” button.', 'Download the archive and extract it into the same folder, replacing the files. The browser picks the new version up within a couple of minutes (or click ⟳ on the extension card).'],
    troubleTitle: 'Troubleshooting',
    trouble: ['“Code did not match” — codes are single-use and expire after 24 hours. Ask for a new one.', '“This browser is switched off” — the board owner revoked it; ask for a new code.', 'The extension disappeared after a restart — its folder was deleted or moved; extract again and load the folder once more.', '“Disable developer mode extensions” warning — close it; the extension keeps working.'],
  },
  hu: {
    meta: 'A tester-huester bővítmény telepítése',
    kicker: 'tester-huester · bővítmény Chrome-hoz és Brave-hez · Windows',
    title: 'Így telepítse a hibajelentő bővítményt – 5 perc',
    lead: 'A bővítmény lefotózza az oldalt az Ön jelöléseivel, és elküldi a megjegyzést a táblára. Szükség van egy 8 karakteres párosító kódra, amelyet a tábla tulajdonosa ad.',
    download: 'Bővítmény letöltése (.zip)',
    version: (v, d) => `${v}. verzió · ${d}`,
    browsersLine: 'Google Chrome-ban és Brave-ben működik. A bővítmények oldala: Chrome – chrome://extensions, Brave – brave://extensions.',
    steps: [
      { title: 'Töltse le és csomagolja ki az archívumot', body: ['Kattintson fent a „Bővítmény letöltése” gombra.', 'Nyissa meg a Letöltések mappát, jobb gomb az archívumon → „Összes kibontása…”.', 'Válasszon állandó helyet, például „Dokumentumok\\tester-huester”, és kattintson a „Kibontás” gombra. Ezt a mappát ne törölje: a böngésző innen tölti be a bővítményt.'] },
      { title: 'Nyissa meg a bővítmények oldalát, és kapcsolja be a „Fejlesztői módot”', body: ['Írja a címsorba: chrome://extensions (Brave-ben: brave://extensions), majd Enter.', 'Jobb felül kapcsolja be a „Fejlesztői mód” kapcsolót.'], img: `${IMG}/1-devmode.png`, alt: 'Fejlesztői mód kapcsoló jobb felül' },
      { title: 'Kattintson a „Kicsomagolt bővítmény betöltése” gombra', body: ['Bal felül megjelenik a gomb.', 'Válassza ki a kibontott mappát (benne van a manifest.json), majd „Mappa kiválasztása”.', 'Megjelenik a „tester-huester” kártya.'], img: `${IMG}/2-loaded.png`, alt: 'A tester-huester kártya betöltés után' },
      { title: 'Rögzítse a 🐞 ikont', body: ['Kattintson a címsor melletti puzzle ikonra, majd a „tester-huester” melletti gombostűre.'] },
      { title: 'Írja be a párosító kódot', body: ['Kattintson a 🐞 ikonra. A „Böngésző csatlakoztatása” mezőbe írja be a kódot (pl. K7PM-3QXR), és kattintson a csatlakozásra.', 'Zöld sor jelenik meg az Ön nevével és a projektekkel, ahová a megjegyzései kerülnek.'], img: `${IMG}/3-pair.png`, alt: 'Bővítmény ablak: párosító kód' },
      { title: 'Készítse el az első megjegyzést', body: ['Bármely oldalon nyomja meg a Ctrl+Shift+Y billentyűket (vagy 🐞 → rögzítés).', 'Karikázza be a helyet, írja le a hibát, és kattintson a Send gombra (vagy Ctrl+Enter). Kész – a megjegyzés a táblán van.'], img: `${IMG}/4-paired.png`, alt: 'Csatlakoztatott böngésző a projektjeivel' },
    ],
    updateTitle: 'Frissítések',
    update: ['Új verziónál a bővítmény ablakában sárga „Új verzió – letöltés” gomb jelenik meg.', 'Töltse le az archívumot, és bontsa ki ugyanabba a mappába a fájlok cseréjével. A böngésző pár percen belül magától betölti (vagy kattintson a ⟳ ikonra a kártyán).'],
    troubleTitle: 'Ha valami nem működik',
    trouble: ['„A kód nem megfelelő” – a kód egyszer használható, 24 óráig érvényes. Kérjen újat.', '„Ez a böngésző le van tiltva” – a tulajdonos visszavonta; kérjen új kódot.', 'Újraindítás után eltűnt a bővítmény – a mappát törölték vagy áthelyezték; bontsa ki újra, és töltse be ismét.', '„Fejlesztői módú bővítmények letiltása” figyelmeztetés – zárja be, a bővítmény tovább működik.'],
  },
}

const pick = (v: string | undefined): Lang => (ORDER.includes(v as Lang) ? (v as Lang) : 'ru')

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ lang?: string }> }): Promise<Metadata> {
  const lang = pick((await searchParams).lang)
  return { title: COPY[lang].meta }
}

export default async function InstallGuide({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const lang = pick((await searchParams).lang)
  const t = COPY[lang]
  const latest = await latestRelease()
  const date = latest ? new Date(latest.releasedAt).toLocaleDateString(lang === 'en' ? 'en-GB' : lang === 'hu' ? 'hu-HU' : 'ru-RU', { timeZone: 'Europe/Budapest' }) : ''
  return (
    <main className={s.page} lang={lang}>
      <nav className={s.langs} aria-label="Language">
        <span className={s.cur}>{LABEL[lang]}</span>
        {ORDER.filter((l) => l !== lang).map((l) => (
          <a key={l} href={`?lang=${l}`} hrefLang={l}>{LABEL[l]}</a>
        ))}
      </nav>
      <p className={s.kicker}>{t.kicker}</p>
      <h1 className={s.title}>{t.title}</h1>
      <p className={s.lead}>{t.lead}</p>
      <div className={s.cta}>
        <a className={s.download} href={LATEST_ZIP_PATH} download>⬇ {t.download}</a>
        {latest && <span className={s.ver}>{t.version(latest.version, date)}</span>}
      </div>
      <p className={s.browsers}>{t.browsersLine}</p>
      <ol className={s.steps}>
        {t.steps.map((st, i) => (
          <li key={i} className={s.step}>
            <span className={s.num}>{i + 1}</span>
            <div className={s.stepBody}>
              <h2>{st.title}</h2>
              {st.body.map((b, j) => <p key={j}>{b}</p>)}
              {st.img && <img src={st.img.replace(`${IMG}/`, `${IMG}/${lang}/`)} alt={st.alt} className={st.img.includes('-pair') ? `${s.shot} ${s.narrow}` : s.shot} loading="lazy" />}
            </div>
          </li>
        ))}
      </ol>
      <section className={s.box}>
        <h2>{t.updateTitle}</h2>
        {t.update.map((b, j) => <p key={j}>{b}</p>)}
      </section>
      <section className={s.box}>
        <h2>{t.troubleTitle}</h2>
        <ul>{t.trouble.map((b, j) => <li key={j}>{b}</li>)}</ul>
      </section>
    </main>
  )
}
