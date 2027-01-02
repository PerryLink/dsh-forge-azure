<div align="center">

# dsh-forge-azure

**面向 DSH 0.4.x 的 Azure DevOps Repos（dev.azure.com）代码托管适配器**

DSH 0.4.x · v0.1.8 · Forge Provider · 零运行时依赖

**简体中文** · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-azure`（Cordis ID：`perrylink-forge-azure`）为 DeepSeek Harness（DSH）0.4.x 的 `ctx.forge` 注册表实现 Azure DevOps Repos（`dev.azure.com`）适配器，支持三层 `<organization>/<project>/<repository>` 坐标映射、Pull Request 状态与策略检查读取、差异/文件内容查询，以及 `markReady` 与 `merge` 写入。

## 核心能力

- **三层 Azure 仓库坐标映射**：自动将 `dev.azure.com` 与传统 `.visualstudio.com` 远程地址及 PR 链接解析为 `owner: '<organization>/<project>'` 与 `name: '<repository>'`。
- **完整 `ForgeProvider` 接口**：实现 `repositoryFromRemote`、`changeRequestFromUrl`、`changeRequestUrl`、`fetch`、`findByHead`、`readiness`、`markReady`、`merge`、`diff`、`fileText` 与 `fileUrl`。
- **检查与描述扩展**：实现 `fetchChecks`、`readDescription` 与 `snapshotBatchSize`，在 DSH 中直接呈现策略检查与 PR 描述。
- **强化 PAT 鉴权**：通过 `AZURE_DEVOPS_TOKEN` 发送 `Authorization: Basic` 请求头，禁用 HTTP 自动重定向（`redirect: 'manual'`），并自动脱敏错误日志。

## 集成能力一览

| 集成层 | 支持方法 | 说明 |
| --- | --- | --- |
| 坐标解析 | `repositoryFromRemote`、`changeRequestFromUrl`、`changeRequestUrl` | 将 `dev.azure.com` 远程地址与 PR 链接标准化为 `ForgeRepository`。 |
| 只读查询 | `fetch`、`findByHead`、`readiness`、`diff`、`fileText`、`fileUrl` | 读取 PR 状态、可合并性、代码差异与仓库文件内容。 |
| 写入操作 | `markReady`、`merge` | 将草稿 PR 转为就绪并支持 `merge` / `squash` / `rebase` 合并。 |
| 可选扩展 | `fetchChecks`、`readDescription`、`snapshotBatchSize` | 提供策略检查结果、PR 描述与快照分批大小控制。 |

## 安装

环境要求：DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`，Node.js `^24.22.3 || >=26.13.1`（纯 ESM，零运行时依赖）。

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

安装后在环境变量中导出具备 Code 权限的 Azure DevOps PAT（默认变量名 `AZURE_DEVOPS_TOKEN`）；若工作区尚未加载 `ctx.forge`，可同时启用随包附带的 `cordis.forge-registry.patch.yml`。

## 配置说明

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | 允许匹配的 Azure DevOps 主机列表（自动归一化旧版 `.visualstudio.com`）。 |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | 保存 Azure DevOps PAT 的环境变量名。 |
| `organization` | `undefined` | 可选默认组织名，用于补全省略组织段的配置。 |
| `apiBaseUrl` | `undefined` | 可选自定义 REST API 基础地址（测试或网关场景）。 |
| `timeoutMs` | `15000` | 单次 API 请求超时时间（毫秒）。 |

其余限流、分页与合并策略参数详见 [docs/configuration.md](docs/configuration.md)。

## 安全与隐私边界

- **凭据隔离与脱敏**：令牌仅通过 `Authorization: Basic` 请求头发送，不写入 URL 或配置文件，禁用自动重定向并在异常日志中自动脱敏。
- **验证边界**：本地回环 Mock HTTP 与真实 DSH `ForgeService` 集成测试全部通过；尚未在真实 Azure DevOps 生产组织执行在线写操作验证，启用 `merge` 前建议先在测试仓验证。
- **适用范围**：默认面向云端 `dev.azure.com`，本地私有化部署的 Azure DevOps Server 自定义路径不在默认验证范围内。

## 文档与许可证

- 中文市场说明：[docs/MARKET-zh.md](docs/MARKET-zh.md)
- English Market Brief: [docs/MARKET-en.md](docs/MARKET-en.md)
- 截图分镜与采集规划：[docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- 详细配置与家族生态：[docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- 许可证：Apache-2.0，见 [LICENSE](LICENSE)
