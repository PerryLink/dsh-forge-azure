# dsh-forge-azure 市场介绍（中文）

## 一句话定位

面向 DSH 0.4.x 的 Azure DevOps Repos（`dev.azure.com`）代码托管适配器，直接注册到 `ctx.forge`，无缝接入 PR 查询、检查、差异与合并流程。

## 核心痛点与解决方式

- **Azure 三层仓库坐标难以映射**：自动解析 `dev.azure.com`（及传统 `.visualstudio.com`）远程地址与 PR 链接为 `owner: '<organization>/<project>'`、`name: '<repository>'`。
- **完整 ForgeProvider 能力覆盖**：实现全部必需方法及 `fetchChecks`、`readDescription`、`snapshotBatchSize` 可选扩展，支持草稿转就绪（`markReady`）与 `merge` / `squash` / `rebase` 合并。
- **PAT 凭据安全隔离**：通过 `AZURE_DEVOPS_TOKEN`（或 `tokenEnv`）以 `Authorization: Basic` 请求头发送，禁用 HTTP 自动重定向（`redirect: 'manual'`），绝不将凭据写入 URL 或错误日志。

## 安全与验证边界

- **验证范围**：本地回环 Mock HTTP 测试与真实 DSH `ForgeService` 集成测试全部通过；尚未在真实 Azure DevOps 生产组织执行在线写操作验证，建议先在测试仓库试跑 `merge`。
- **零运行时依赖**：纯 ESM 实现，仅依赖 Node.js 内置 API。
