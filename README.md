# office

Личный онлайн-офис для ведения проектов: WordPress, свой плагин и своя тема.

| Папка | Что это |
|---|---|
| `plugin/office-core/` | Логика: таблицы, права, REST API `office/v1`, защита входа |
| `theme/office-app/` | Интерфейс: маршруты, шаблоны экранов, собранные стили и скрипты |
| `src/` | Исходники CSS и JS, собираются в `theme/office-app/assets/dist/` |
| `docs/design/` | Макеты интерфейса (образец вёрстки), описание в `docs/design/planner/DESIGN.md` |
| `docs/INSTALL.md` | Установка, обновление, что проверить |

Сборка: `npm ci && npm run build`.
