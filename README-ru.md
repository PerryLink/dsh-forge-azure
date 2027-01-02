<div align="center">

# dsh-forge-azure

**Провайдер Forge для Azure DevOps Repos (dev.azure.com) в DSH 0.4.x**

DSH 0.4.x · v0.1.7 · Forge Provider · Без зависимостей времени выполнения

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · **Русский**

</div>

`dsh-forge-azure` (Cordis ID: `perrylink-forge-azure`) реализует контракт `ForgeProvider` для Azure DevOps Repos (`dev.azure.com`) в реестре `ctx.forge` DSH 0.4.x, поддерживая трёхуровневые координаты `<organization>/<project>/<repository>`, чтение PR, проверок политик, диффов, файлов, `markReady` и `merge`.

## Ключевые возможности

- **Трёхуровневое сопоставление координат**: нормализует удалённые URL `dev.azure.com` и `.visualstudio.com` в `owner: '<organization>/<project>'` и `name: '<repository>'`.
- **Полный интерфейс `ForgeProvider`**: реализует чтение PR, диффов, файлов, `markReady` и `merge`.
- **Опциональные расширения**: поддерживает `fetchChecks`, `readDescription` и `snapshotBatchSize`.
- **Усиленная PAT-аутентификация**: передаёт `Authorization: Basic` из `AZURE_DEVOPS_TOKEN`, запрещает редиректы (`redirect: 'manual'`) и скрывает токены в логах.

## Поверхность интеграции

| Слой | Методы | Назначение |
| --- | --- | --- |
| Разбор URL | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Преобразует адреса и ссылки `dev.azure.com` в `ForgeRepository`. |
| Чтение и файлы | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Получает статус PR, готовность к слиянию, диффы и файлы. |
| Запись | `markReady`, `merge` | Снимает статус черновика и выполняет `merge` / `squash` / `rebase`. |
| Расширения | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Возвращает проверки политик, описание PR и размер пакета. |

## Установка

Требования: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (чистый ESM, без зависимостей времени выполнения).

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

Экспортируйте PAT в `AZURE_DEVOPS_TOKEN` с минимальными правами Code; если `ctx.forge` ещё не подключён, активируйте также `cordis.forge-registry.patch.yml`.

## Конфигурация

| Ключ | По умолчанию | Описание |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | Разрешённые хосты Azure DevOps. |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | Имя переменной окружения с PAT. |
| `organization` | `undefined` | Опциональная организация по умолчанию. |
| `apiBaseUrl` | `undefined` | Пользовательский базовый URL REST API для тестов/шлюзов. |
| `timeoutMs` | `15000` | Таймаут HTTP-запроса (мс). |

Дополнительные лимиты и пагинацию см. в [docs/configuration.md](docs/configuration.md).

## Безопасность и конфиденциальность

- **Гигиена учётных данных**: токены передаются только в `Authorization: Basic`, вырезаются из логов/ошибок и не пересылаются при HTTP-редиректах.
- **Граница проверки**: локальные mock HTTP-тесты и интеграция с реальным `ForgeService` пройдены; боевые операции записи в Azure DevOps не проверялись—сначала проверьте на тестовом репозитории.
- **Область применения**: облачный `dev.azure.com`.

## Документация и лицензия

- Описание для маркета (кит.): [docs/MARKET-zh.md](docs/MARKET-zh.md)
- Описание для маркета (англ.): [docs/MARKET-en.md](docs/MARKET-en.md)
- План скриншотов: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Настройка и экосистема: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- Лицензия: Apache-2.0, см. [LICENSE](LICENSE)
