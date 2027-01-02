<div align="center">

# dsh-forge-azure

**Azure DevOps Repos (dev.azure.com) Forge-Provider-Plugin für DSH 0.4.x**

DSH 0.4.x · v0.1.8 · Forge Provider · Keine Laufzeitabhängigkeiten

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · **Deutsch** · [Русский](README-ru.md)

</div>

`dsh-forge-azure` (Cordis ID: `perrylink-forge-azure`) implementiert den DSH-0.4.x-`ForgeProvider`-Vertrag für Azure DevOps Repos (`dev.azure.com`) und bindet `<organization>/<project>/<repository>` in `ctx.forge` für PR-Status, Richtlinienprüfungen, Diffs, Dateien, `markReady` und `merge` ein.

## Kernfunktionen

- **Dreistufiges Koordinaten-Mapping**: Normalisiert `dev.azure.com`- und `.visualstudio.com`-Remotes/PR-Links zu `owner: '<organization>/<project>'` und `name: '<repository>'`.
- **Vollständige `ForgeProvider`-API**: Unterstützt PR-Abfragen, Diffs, Dateien, `markReady` und `merge`.
- **Optionale Erweiterungen**: Implementiert `fetchChecks`, `readDescription` und `snapshotBatchSize`.
- **Gehärtete PAT-Authentifizierung**: Sendet `Authorization: Basic` aus `AZURE_DEVOPS_TOKEN`, blockiert Weiterleitungen (`redirect: 'manual'`) und schwärzt Tokens in Logs.

## Integrationsfläche

| Ebene | Unterstützte Methoden | Zweck |
| --- | --- | --- |
| URL-Auflösung | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Mappt `dev.azure.com`-Remotes und PR-Links auf `ForgeRepository`. |
| PR-Lesen & Dateien | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Liest PR-Status, Merge-Bereitschaft, Diffs und Dateien. |
| PR-Schreiben | `markReady`, `merge` | Aktiviert Entwurfs-PRs und führt `merge` / `squash` / `rebase` aus. |
| Erweiterungen | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Liefert Prüfungen, Beschreibungen und Batch-Größe. |

## Installation

Voraussetzungen: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (reines ESM, keine Laufzeitabhängigkeiten).

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

Exportieren Sie Ihr PAT über `AZURE_DEVOPS_TOKEN` mit minimalen Code-Rechten; falls `ctx.forge` noch nicht geladen ist, aktivieren Sie zusätzlich `cordis.forge-registry.patch.yml`.

## Konfiguration

| Schlüssel | Standard | Beschreibung |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | Erlaubte Azure-DevOps-Hosts. |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | Umgebungsvariable für das Azure-DevOps-PAT. |
| `organization` | `undefined` | Optionale Standardorganisation. |
| `apiBaseUrl` | `undefined` | Optionale benutzerdefinierte REST-API-Basis-URL. |
| `timeoutMs` | `15000` | HTTP-Timeout pro Anfrage (ms). |

Weitere Limits und Paginierungsoptionen siehe [docs/configuration.md](docs/configuration.md).

## Sicherheit und Datenschutz

- **Zugangsdaten-Hygiene**: Tokens werden ausschließlich im `Authorization: Basic`-Header übertragen, in Logs geschwärzt und nie über HTTP-Weiterleitungen mitgesendet.
- **Prüfgrenze**: Lokale Mock-HTTP- und echte `ForgeService`-Integrationstests bestehen; Live-Schreibvorgänge gegen eine produktive Azure-DevOps-Organisation wurden noch nicht getestet—zuerst in einem Test-Repo prüfen.
- **Geltungsbereich**: Ausgelegt für die Cloud `dev.azure.com`.

## Dokumentation und Lizenz

- Marktübersicht (Chinesisch): [docs/MARKET-zh.md](docs/MARKET-zh.md)
- Marktübersicht (Englisch): [docs/MARKET-en.md](docs/MARKET-en.md)
- Screenshot-Storyboard: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Konfiguration & Ökosystem: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- Lizenz: Apache-2.0, siehe [LICENSE](LICENSE)
