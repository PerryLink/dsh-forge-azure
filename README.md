# dsh-forge-azure

[![DSH plugin](https://img.shields.io/badge/dsh--plugin-✅-green)](https://github.com/topics/dsh-plugin)

English | [简体中文](README-zh.md)

**Azure DevOps Repos (`dev.azure.com`) forge provider for DeepSeek Harness 0.4.x — registers into `ctx.forge` to inspect pull requests, checks, diffs, and files, and run `markReady` and `merge`.**

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` (`0.4.1-alpha.1` PTC default mode compatible) · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · Zero runtime dependencies
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm 累计下载量：**923**（2026-12-19 至 2026-12-21，[官方 API 核验](https://api.npmjs.org/downloads/point/2026-12-19:2026-12-21/dsh-forge-azure)；npm 官方口径，含 CI/镜像/爬虫）
<!-- /automd:npm-downloads -->


### Try This First

> Check the open pull request status, policy checks, and diff for the current Azure DevOps branch.

## Overview

`dsh-forge-azure` implements the DeepSeek Harness (DSH) 0.4.x `ForgeProvider` contract for Azure DevOps Repos (`dev.azure.com`). It ships both as a zero-dependency provider library and as a Cordis plugin bundle (`cordis.patch.yml`, plus optional `cordis.forge-registry.patch.yml`), bridging Azure DevOps into DSH's `ctx.forge` registry alongside the official GitHub and GitLab providers.

It maps Azure's three-level `<organization>/<project>/<repository>` hierarchy cleanly onto DSH's `ForgeRepository` model (`forge: 'azure'`, `host: 'dev.azure.com'`, `owner: '<organization>/<project>'`, `name: '<repository>'`), enabling pull request status reads, checks, diffs, file lookups, `markReady`, and `merge`.

## Quick Start

Install the package in your DeepSeek Harness workspace:

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

Export an Azure DevOps Personal Access Token (PAT) with Code (Read & Write) scope:

```bash
# macOS / Linux
export AZURE_DEVOPS_TOKEN="your-azure-devops-pat"
# Windows PowerShell
$env:AZURE_DEVOPS_TOKEN = "your-azure-devops-pat"
```

Register the plugin via `cordis.patch.yml` (or enable the registry patch `cordis.forge-registry.patch.yml` if your workspace does not already load `ctx.forge`), then try in an Azure DevOps repo: `Check the open pull request status and policy checks for this branch`. Full wiring examples are in [docs/configuration.md](docs/configuration.md).

## Core Capabilities

- **Three-level Azure repo mapping**: Parses Azure DevOps Git remotes and pull request URLs into `owner: '<organization>/<project>'` and `name: '<repository>'` without losing project scoping.
- **Complete required `ForgeProvider` surface**: Implements `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl`, `fetch`, `findByHead`, `readiness`, `markReady`, `merge`, `diff`, `fileText`, and `fileUrl`.
- **Optional checks & description support**: Implements `fetchChecks`, `readDescription`, and `snapshotBatchSize` for richer PR review context in DSH.
- **Hardened PAT authentication**: Sends HTTP Basic `Authorization: Basic base64(":" + PAT)` headers read from `AZURE_DEVOPS_TOKEN` (or configured `tokenEnv`/`token`), never embeds credentials in URLs or logs, and refuses automatic HTTP redirects.
- **Zero runtime dependencies**: Uses built-in Node.js APIs only, keeping installation footprint minimal and predictable.

## How It Works

1. **Registration**: On startup, the Cordis plugin registers the Azure provider into DSH's `ctx.forge` service under `forge: 'azure'`.
2. **Remote & URL Resolution**: When DSH inspects a repository remote or PR URL pointing to `dev.azure.com`, `repositoryFromRemote` and `changeRequestFromUrl` normalize the three-level org/project/repo coordinates.
3. **Authenticated API Execution**: Provider methods call Azure DevOps REST endpoints with Basic PAT auth and `redirect: 'manual'`, translating PR metadata, policy evaluations, diffs, and merge operations into standard `ForgeService` structures.

## Commands, Tools & UI

`dsh-forge-azure` does not add standalone slash commands or custom UI panels; it integrates directly into DSH's `ctx.forge` registry so built-in and third-party Forge workflows work transparently against Azure DevOps Repos.

| Integration Layer | Supported Methods | Purpose |
| --- | --- | --- |
| Remote & URL parsing | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Map `dev.azure.com` remotes and PR links to `ForgeRepository` |
| PR reads & files | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Inspect pull request state, diffs, and repository files |
| PR writes | `markReady`, `merge` | Convert draft PRs to active and complete merges |
| Optional extensions | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Surface status checks, PR descriptions, and batch sizing |

## Configuration

Configure the provider through `cordis.patch.yml` and environment variables; see [docs/configuration.md](docs/configuration.md) for all keys, defaults, and `cordis.forge-registry.patch.yml` setup:

- `tokenEnv`: Environment variable name holding the Azure DevOps PAT (defaults to `AZURE_DEVOPS_TOKEN`).
- `token`: Optional inline PAT override (prefer environment variables over storing secrets in config files).
- `apiBaseUrl` / timeout options: Optional overrides for testing or custom gateways (see [docs/configuration.md](docs/configuration.md)).

## Security Boundaries, Permissions & Known Limitations

- **Credential hygiene**: Tokens are transmitted exclusively via `Authorization: Basic` headers, redacted from error messages and logs, and never forwarded across HTTP redirects (`redirect: 'manual'`).
- **Verification boundary**: All 79/79 automated tests pass against local loopback mock HTTP servers and the real DSH `ForgeService` integration layer; the provider has **not** yet been verified against a live Azure DevOps organization or live PAT.
- **Cloud-first scope**: Targets `dev.azure.com` Azure DevOps Repos; on-premises Azure DevOps Server instances with custom URL paths are outside the default verification scope.

## Compatibility

- **DeepSeek Harness**: `>=0.4.0-rc.1 <0.5.0-0` (compatible with `0.4.1-alpha.1` PTC default mode)
- **Node.js**: `^24.22.3 || >=26.13.1`
- **Runtime dependencies**: Zero
- **Target forge**: Azure DevOps Repos (`dev.azure.com`)

## Extensions & Advanced Usage

- **Programmatic library usage**: Import the provider factory directly in Node.js scripts or custom Cordis plugins when you need Azure DevOps PR automation outside the default bundle.
- **Bundled forge registry patch**: If your DSH setup does not already activate `ctx.forge`, merge `cordis.forge-registry.patch.yml` alongside `cordis.patch.yml`.

## FAQ

**Does `dsh-forge-azure` modify the official DeepSeek Harness codebase or `~/.dsh`?**
No. It registers purely through the official `ctx.forge` plugin extension point and Cordis configuration patches.

**How should I scope my Azure DevOps PAT?**
Grant the minimum Code scopes required by your workflow: Read-only if you only inspect PRs, diffs, and checks; Code (Read & Write) if you invoke `markReady` or `merge`.

**Has this been tested on a live Azure DevOps organization?**
Not yet. Verification covers 79/79 local mock HTTP tests and real DSH `ForgeService` integration tests. Test in a non-production repository before enabling `merge` in production workflows.

## Ecosystem & Interoperability

`dsh-forge-azure` is part of the PerryLink Forge provider suite alongside `dsh-forge-bitbucket` and `dsh-forge-gitee`, and works with any DSH plugin that consumes `ctx.forge`. See [docs/family.md](docs/family.md) for the complete PerryLink plugin catalog.

## Development & License

```bash
npm test
```

Licensed under the [Apache-2.0](LICENSE) License.

<!-- automd:footer -->

### 从 DSH Desktop 市场安装

所有 PerryLink 插件均可在 DSH Desktop 内置市场中浏览：**市场 → 来源 → 添加来源 → 粘贴** `https://perrylink-dsh-catalog.perrylink.workers.dev/catalog-source.json` **→ 选中**。安装仍需通过市场的 npm 身份校验与你的确认。
<!-- /automd:footer -->
