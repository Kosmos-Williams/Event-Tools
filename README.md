# Event Tools

**Русский** | [English version (SignPath review)](README.en.md)

Открытый Electron-установщик для Windows (`EventToolsInstaller.exe`) и клиентские Lua-скрипты **Event Tools** — помощник для проведения и администрирования мероприятий в GTA San Andreas / SA-MP (MoonLoader на Windows, MonetLoader / NeoMLoader на Android).

- **Страница проекта и скачивания:** <https://arzcode.cc/eventtools>
- **Версия скрипта для ПК:** `1.0.6.1` (`scripts/pc/eventtools.lua`)
- **Версия скрипта для телефона:** `1.0.5.2` (`scripts/mobile/eventtools_mobile.lua`)

---

## Состав репозитория

- `src/`, `build/`, `test/` — исходный код Electron-установщика для Windows (`EventToolsInstaller.exe`) с проверкой подписи манифеста ECDSA P-256, проверкой домена источника и SHA-256.
- `scripts/pc/eventtools.lua` — открытый исходный код **Event Tools (ПК)** для MoonLoader 0.26+ (`1.0.6.1`).
- `scripts/mobile/eventtools_mobile.lua` — открытый исходный код **Event Tools Mobile** для MonetLoader / NeoMLoader (`1.0.5.2`).
- `scripts/EventTools/` — стандартные пресеты мероприятий (`events/*.json`), база телепортов (`teleports.json`), база скинов (`skins.json`) и шаблоны настроек по умолчанию.

---

## Возможности

- **Установщик (`EventToolsInstaller.exe`):**
  - Автоматически находит папки игры Arizona / SA-MP по конфигу лаунчера или ограниченному поиску на диске.
  - Проверяет путь на отсутствие кириллицы/не-ASCII символов (требование MoonLoader / LuaJIT) и права на запись.
  - Проверяет удалённый манифест релиза подписью **ECDSA P-256 (SHA-256, IEEE P1363)** по вшитому публичному ключу в `build/app.config.js`, контролирует защиту от отката версий (`minVersion`, `minSeq`), а также сверяет `SHA-256` и точный размер файлов в байтах.
  - Сохраняет пользовательские конфиги и делает резервную копию предыдущих скриптов `eventtools.*` / `eventhelper.*` в `moonloader/EventTools/backups/`.
- **Игровые скрипты (`eventtools.lua` / `eventtools_mobile.lua`):**
  - Интерфейс настроек `/eventmenu`, пресеты мероприятий, биндер `/smp` и цепочки быстрого запуска (`/aoapply`, `/aoquick`).
  - Встроенные защиты и режимы мероприятий (`antiGun`, `antiHp`, `antiArmour`, `antiDm`, `antiTk`, `antiUnfreeze`, `antiJetpack`, `Горячая картошка`, `Стрела 5х5`).
  - Статистика мероприятий, подсчёт участников в радиусе активной арены и экспорт логов по желанию пользователя.

---

## Сборка и установка

### Сборка установщика (`EventToolsInstaller.exe`)

Требуется **Node.js 20+** (проверено на Node 22) для Windows x64.

```bash
npm ci
npm test
npm run build
```

Неподписанный портативный исполняемый файл создаётся по пути `dist/EventToolsInstaller.exe`.

### Ручная установка скрипта (без `.exe`)

- **Windows (MoonLoader):** скопируйте `scripts/pc/eventtools.lua` и папку `scripts/EventTools/` в `<game_dir>\moonloader\`.
- **Android (MonetLoader / NeoMLoader):** скопируйте `scripts/mobile/eventtools_mobile.lua` и папку `scripts/EventTools/` в папку `monetloader/` вашей игры.

---

## Удаление (Uninstallation)

- **Установщик:** удалите портативный файл `EventToolsInstaller.exe` и (если создавалась) папку локальных настроек `%APPDATA%\event-tools-installer\`. Программа не создаёт записей в реестре, служб Windows, элементов автозагрузки или системных файлов.
- **ПК-скрипт:** удалите `<game_dir>\moonloader\eventtools.luac` (и/или `eventtools.lua`) и папку `<game_dir>\moonloader\EventTools\`.
- **Мобильный скрипт:** удалите `<monetloader_dir>/eventtools_mobile.luac` (и/или `eventtools_mobile.lua`) и папку `<monetloader_dir>/EventTools/`.

---

## Политика конфиденциальности (Privacy policy)

Event Tools **не собирает, не хранит и не передаёт персональные данные пользователей, аналитику или телеметрию**. Все сетевые обращения выполняются только по инициативе пользователя для загрузки публичных файлов обновлений, конфигов и каталога скинов (`files.arzcode.cc`, `api.arztools.tech`), чтения публичных Google-таблиц или добровольной отправки игрового отчёта на `arizona-event.bothost.tech` (отключена по умолчанию и требует личный API-ключ). Подробности — в [PRIVACY.md](PRIVACY.md).

> This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

---

## Политика подписи кода (Code signing policy)

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

Официальные подписанные сборки для Windows собираются исключительно через GitHub Actions из этого публичного репозитория (локальные неподписанные сборки разработчика на подпись не отправляются).

- **Committers and reviewers (разработчики и ревьюеры):** [Kosmos_Williams](https://github.com/Kosmos-Williams)
- **Approvers (подтверждающие подпись):** [Kosmos_Williams](https://github.com/Kosmos-Williams)
- **Политика конфиденциальности (Privacy policy):** [PRIVACY.md](PRIVACY.md)
- **Политика безопасности (Security policy):** [SECURITY.md](SECURITY.md)

---

## Лицензия

[GNU GPL v3.0](LICENSE) (`GPL-3.0-only`) — любые модификации и производные сборки должны сохранять авторство и публиковаться с открытым исходным кодом под той же лицензией.
