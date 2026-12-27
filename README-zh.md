# dsh-forge-azure

[![DSH plugin](https://img.shields.io/badge/dsh--plugin-✅-green)](https://github.com/topics/dsh-plugin)

[English](README-en.md) | 简体中文

**面向 DeepSeek Harness 0.3.x 的 Azure DevOps Repos（`dev.azure.com`）Forge 提供器——注册到 `ctx.forge`，支持拉取请求状态、检查、diff、文件读取以及 `markReady` 与 `merge` 写操作。**

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` · Node `>=24.9.0 <25 || >=26.13.1` · Apache-2.0 · 零运行时依赖
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm 累计下载量：**923**（2026-12-19 至 2026-12-21，[官方 API 核验](https://api.npmjs.org/downloads/point/2026-12-19:2026-12-21/dsh-forge-azure)；npm 官方口径，含 CI/镜像/爬虫）
<!-- /automd:npm-downloads -->

## 简介

`dsh-forge-azure` 为 DeepSeek Harness（DSH）0.3.x 实现了面向 Azure DevOps Repos（`dev.azure.com`）的 `ForgeProvider` 契约，既可作为零依赖的提供器库单独引入，也随包附带 Cordis 插件配置（`cordis.patch.yml` 与可选 `cordis.forge-registry.patch.yml`），在官方 GitHub / GitLab 提供器之外扩展 `ctx.forge` 生态。

插件将 Azure DevOps 独有的三级仓库层级 `<organization>/<project>/<repository>` 规范映射为 DSH 的 `ForgeRepository` 模型（`forge: 'azure'`、`host: 'dev.azure.com'`、`owner: '<organization>/<project>'`、`name: '<repository>'`），完整覆盖拉取请求查询、评审检查、diff 与受控合并流程。

## 快速上手

在 DeepSeek Harness 工作区中安装插件：

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

导出具有 Code（Read & Write）权限的 Azure DevOps 个人访问令牌（PAT）：

```bash
# macOS / Linux
export AZURE_DEVOPS_TOKEN="your-azure-devops-pat"
# Windows PowerShell
$env:AZURE_DEVOPS_TOKEN = "your-azure-devops-pat"
```

通过 `cordis.patch.yml` 启用插件（若工作区尚未加载 `ctx.forge`，可一并引入 `cordis.forge-registry.patch.yml`），重启后在 Azure DevOps 仓库会话中直接试一句：`查看当前分支 PR 的状态和策略检查结果`。完整配置说明见 [docs/configuration.md](docs/configuration.md)。

## 核心能力

- **三级层级精准映射**：自动解析 `dev.azure.com` 的 Git 远程地址与 PR 链接，将其映射为 `owner: '<organization>/<project>'` 与 `name: '<repository>'`，保留项目边界。
- **完整必需 `ForgeProvider` 方法**：实现 `repositoryFromRemote`、`changeRequestFromUrl`、`changeRequestUrl`、`fetch`、`findByHead`、`readiness`、`markReady`、`merge`、`diff`、`fileText` 与 `fileUrl`。
- **可选检查与描述增强**：实现 `fetchChecks`、`readDescription` 与 `snapshotBatchSize`，向 DSH 评审工作流提供检查状态与 PR 正文。
- **安全 PAT 认证机制**：采用 HTTP Basic `Authorization: Basic base64(":" + PAT)` 请求头（默认读取 `AZURE_DEVOPS_TOKEN`，支持自定义 `tokenEnv` 或 `token`），绝不将令牌写入 URL 或日志，且禁止自动跟随 HTTP 重定向。
- **零运行时依赖**：仅依赖 Node.js 原生能力，安装轻量、行为可控。

## 工作原理

1. **服务注册**：插件启动时将 Azure 提供器以 `forge: 'azure'` 注册到 DSH 的 `ctx.forge` 注册表。
2. **远程与链接解析**：当 DSH 处理指向 `dev.azure.com` 的仓库或 PR 链接时，由 `repositoryFromRemote` 和 `changeRequestFromUrl` 归一化组织、项目与仓库坐标。
3. **受控 API 调用**：各方法携带 Basic PAT 请求头并以不跟随重定向的方式访问 Azure DevOps REST API，将 PR 状态、检查项、diff 与合并操作转换为标准 `ForgeService` 数据结构。

## 命令、工具与界面

`dsh-forge-azure` 不新增独立斜杠命令或自定义面板，而是直接挂载到 DSH 的 `ctx.forge` 服务层，使所有依赖 `ctx.forge` 的内置与第三方插件开箱支持 Azure DevOps Repos。

| 集成层面 | 已实现方法 | 用途说明 |
| --- | --- | --- |
| 远程与 URL 解析 | `repositoryFromRemote`、`changeRequestFromUrl`、`changeRequestUrl` | 将 `dev.azure.com` 远程与 PR 链接映射为 `ForgeRepository` |
| PR 读取与文件 | `fetch`、`findByHead`、`readiness`、`diff`、`fileText`、`fileUrl` | 查询 PR 状态、就绪度、代码差异与仓库文件 |
| PR 写操作 | `markReady`、`merge` | 将草稿 PR 转为就绪并执行合并 |
| 可选扩展 | `fetchChecks`、`readDescription`、`snapshotBatchSize` | 提供检查状态、PR 描述文本与快照批大小 |

## 配置

通过 `cordis.patch.yml` 与环境变量进行配置，完整字段、默认值与 `cordis.forge-registry.patch.yml` 接入方式见 [docs/configuration.md](docs/configuration.md)：

- `tokenEnv`：存放 Azure DevOps PAT 的环境变量名（默认 `AZURE_DEVOPS_TOKEN`）。
- `token`：可选内联 PAT 覆盖项（建议优先使用环境变量，避免密钥落盘）。
- `apiBaseUrl` / 超时参数：可选覆盖项，用于本地测试或自定义网关（详见 [docs/configuration.md](docs/configuration.md)）。

## 安全边界、权限与已知限制

- **凭据保护**：PAT 仅通过 `Authorization: Basic` 请求头发送，不会出现在 URL、日志或错误信息中；请求默认不跟随重定向，避免凭据泄露给第三方主机。
- **实测边界说明**：当前 79/79 项自动化测试全部通过（基于本地回环 mock HTTP 服务与真实 DSH `ForgeService` 集成测试），**尚未针对真实 Azure DevOps 组织与真实 PAT 进行线上联调验证**。
- **适用范围**：默认面向云端 `dev.azure.com`；自定义路径的本地部署 Azure DevOps Server 不在默认验证范围内。

## 兼容性

- **DeepSeek Harness**：`>=0.4.0-rc.1 <0.5.0-0`
- **Node.js**：`>=24.9.0 <25 || >=26.13.1`
- **运行时依赖**：零依赖
- **目标托管平台**：Azure DevOps Repos（`dev.azure.com`）

## 扩展与进阶

- **作为库编程调用**：可在自定义 Node.js 脚本或 Cordis 插件中直接导入提供器工厂，复用 Azure DevOps PR 封装。
- **独立启用 Forge 注册表**：若宿主尚未启用 `ctx.forge`，可配合仓库内置的 `cordis.forge-registry.patch.yml` 一起加载。

## FAQ

**安装 `dsh-forge-azure` 会修改官方 DeepSeek Harness 源码或 `~/.dsh` 目录吗？**
不会。插件完全通过 DSH 官方 `ctx.forge` 扩展点与 Cordis 配置补丁接入。

**Azure DevOps PAT 应该授予哪些最小权限？**
若仅用于只读查询 PR、检查项与 diff，授予 Code（Read）即可；若需要执行 `markReady` 或 `merge`，需授予 Code（Read & Write）。

**可以在生产仓库直接开启自动合并吗？**
由于当前验证基于本地 mock 与 DSH `ForgeService` 集成测试、尚未在真实 Azure 组织完成实测，建议先在测试仓库验证读写行为后再用于生产流程。

## 生态与互操作

`dsh-forge-azure` 与 `dsh-forge-bitbucket`、`dsh-forge-gitee` 共同组成 PerryLink 多平台 Forge 提供器套件，可与任意基于 `ctx.forge` 的 DSH 代码评审或自动化插件协同工作。完整的 PerryLink 插件目录见 [docs/family.md](docs/family.md)。

## 开发与许可证

```bash
npm test
```

本项目基于 [Apache-2.0](LICENSE) 许可证开源。

<!-- automd:footer -->
