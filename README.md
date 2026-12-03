# office

Личный онлайн-офис для ведения проектов: WordPress, свой плагин и своя тема.

| Папка | Что это |
|---|---|
| `plugin/office-core/` | Логика: таблицы, права, REST API `office/v1`, защита входа |
| `theme/office-app/` | Интерфейс: маршруты, шаблоны экранов, собранные стили и скрипты |
| `src/` | Исходники CSS и JS, собираются в `theme/office-app/assets/dist/` |
| `docs/TZ.md` | Техническое задание |
| `docs/design/planner/` | Макеты интерфейса (образец вёрстки), описание в `docs/design/planner/DESIGN.md` |
| `docs/INSTALL.md` | Установка, обновление, проверки для разработки |
| `DECISIONS.md` | Журнал решений |
| `AGENTS.md`, `CLAUDE.md` | Правила работы над проектом для ИИ-помощников |
| `docs/ROADMAP.md` | Очередь задач и согласованные решения заказчицы |
| `tools/` | Стенд и сценарии проверок (`tools/stand`), PHP-юниты |

Сборка: `npm ci && npm run build`.
