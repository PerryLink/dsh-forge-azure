# dsh-forge-azure 截图分镜与采集规划

> 约定：本仓库仅在 `docs/SCREENSHOT-STORYBOARD.md` 中规划真实 1440×900 脱敏截图方案；在真实 PNG 落盘前，不在 11 语 README 中嵌入占位 `<img>`。

## 采集目录与分辨率

- 临时采集目录：`C:\dshcap\dsh-forge-azure\`
- 统一分辨率：`1440×900`（PNG，脱敏或本地 Mock 仓库数据）

## 分镜清单

| 编号 | 文件名建议 | 场景与画面焦点 | 脱敏要求 |
| --- | --- | --- | --- |
| Shot 1 | `01-forge-pr-status.png` | DSH 会话查询当前 Azure DevOps 分支的 PR 状态、策略检查（Policy Checks）与可合并性 | 隐藏真实组织名、PAT 与邮箱，使用虚构 `acme/Web Shop` |
| Shot 2 | `02-pr-diff-and-files.png` | 展示通过 `ctx.forge` 读取的 PR 差异与仓库文件内容预览 | 不出现真实业务代码或私有仓库 URL |
| Shot 3 | `03-cordis-config-patch.png` | 展示 `cordis.patch.yml` 与 `AZURE_DEVOPS_TOKEN` 环境变量配置提示 | 仅展示环境变量名，绝不显示真实令牌值 |
