<div align="center">

# dsh-forge-azure

**Azure DevOps Repos (dev.azure.com) Forge Provider Plugin for DSH 0.4.x**

DSH 0.4.x · v0.1.7 · Forge Provider · Zero Runtime Dependencies

[简体中文](README.md) · **English** · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-azure` (Cordis ID: `perrylink-forge-azure`) implements the DeepSeek Harness (DSH) 0.4.x `ForgeProvider` contract for Azure DevOps Repos (`dev.azure.com`), mapping Azure's three-level `<organization>/<project>/<repository>` hierarchy into `ctx.forge` for pull request status, policy checks, diffs, file reads, `markReady`, and `merge`.

## Core Capabilities

- **Three-Level Coordinate Mapping**: Normalizes `dev.azure.com` and legacy `.visualstudio.com` remotes and PR links into `owner: '<organization>/<project>'` and `name: '<repository>'`.
- **Complete Required `ForgeProvider` Surface**: Implements `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl`, `fetch`, `findByHead`, `readiness`, `markReady`, `merge`, `diff`, `fileText`, and `fileUrl`.
- **Checks & Description Extensions**: Implements `fetchChecks`, `readDescription`, and `snapshotBatchSize` for richer PR review context in DSH.
- **Hardened PAT Auth**: Sends `Authorization: Basic` headers from `AZURE_DEVOPS_TOKEN`, blocks automatic HTTP redirects (`redirect: 'manual'`), and redacts tokens from errors and logs.

## Integration Surface

| Layer | Supported Methods | Purpose |
| --- | --- | --- |
| Remote & URL parsing | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Map `dev.azure.com` remotes and PR links to `ForgeRepository`. |
| PR reads & files | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Inspect pull request state, readiness, diffs, and repository files. |
| PR writes | `markReady`, `merge` | Convert draft PRs to active and complete `merge` / `squash` / `rebase`. |
| Optional extensions | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Surface policy checks, PR descriptions, and snapshot batch sizing. |

## Installation

Requirements: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (pure ESM, zero runtime dependencies).

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

Export an Azure DevOps PAT with minimum required Code scopes via `AZURE_DEVOPS_TOKEN`; if your workspace does not already load `ctx.forge`, also enable the bundled `cordis.forge-registry.patch.yml`.

## Configuration

| Key | Default | Description |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | Allowed Azure DevOps hostnames (legacy `.visualstudio.com` hosts normalize automatically). |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | Environment variable name holding the Azure DevOps PAT. |
| `organization` | `undefined` | Optional default Azure DevOps organization name. |
| `apiBaseUrl` | `undefined` | Optional custom REST API base URL for testing or custom gateways. |
| `timeoutMs` | `15000` | Per-request HTTP timeout in milliseconds. |

See [docs/configuration.md](docs/configuration.md) for concurrency, pagination, and merge-method options.

## Security & Privacy

- **Credential Hygiene**: Tokens are sent solely in `Authorization: Basic` headers, never embedded in URLs or logs, and never forwarded across HTTP redirects (`redirect: 'manual'`).
- **Verification Boundary**: Local loopback mock HTTP tests and real DSH `ForgeService` integration tests pass; live writes against a production Azure DevOps organization have not yet been verified—validate in a non-production repo first.
- **Scope**: Targets cloud `dev.azure.com`; on-premises Azure DevOps Server custom URL paths are outside the default verification scope.

## Documentation & License

- Chinese Market Brief: [docs/MARKET-zh.md](docs/MARKET-zh.md)
- English Market Brief: [docs/MARKET-en.md](docs/MARKET-en.md)
- Screenshot Storyboard: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Configuration & Ecosystem: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- License: Apache-2.0, see [LICENSE](LICENSE)
