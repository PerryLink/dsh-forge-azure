# dsh-forge-azure

> **状态（2026-12-18，包版本 0.1.4）**：本地 MVP，DSH `0.3.0-rc.4` 兼容/验证轮。发布口径：**0.1.4 由 2026-12-18-rc4 发布流程首发到 npm**；首版采用 token bootstrap（有效 `NPM_TOKEN`），后续版本走 OIDC Trusted Publishing（需在 npm 包设置配置 trusted publisher: repo=PerryLink/dsh-forge-azure, workflow=release.yml, environment 空, permission=publish；本仓已含 `.github/workflows/release.yml`（当前版本存在性 guard + OIDC，见 PUBLISHING.md））。未修改 DSH 官方仓；
> 未读写真实 `~/.dsh`；**未连接过真实 Azure DevOps 组织，也没有使用真实 PAT**。
> 所有“已实现/已验证”都以本地 loopback mock HTTP 测试与真实 DSH 0.3.0-rc.3 / 0.3.0-rc.4
> `ForgeService` 集成测试为依据。
>
> 最近一次核验：DeepSeek Harness `dsh-v0.3.0-rc.4`（2026-12-18）。

DeepSeek Harness **0.3.x** 的 Azure DevOps Repos（`dev.azure.com`）forge provider：
provider 库 + Cordis 插件包装。读取 pull request 的状态、检查、diff、文件与描述，并实现
`markReady` 与 `merge` 写操作。

---

## 0. 结论速览

- **官方 forge provider 仍只有 GitHub / GitLab**；`packages/experimental/` 下没有 Azure 实现。
- **契约**：本机 checkout `/home/yy/deepseek-harness` 为 **0.3.0-rc.4**（提交 `9e7a095561`；
  最初研究基线是 0.3.0-rc.3 `d87fa15ef2`）。npm 上 `@deepseek-ai/dsh-experimental-forge` 为
  **0.3.0-rc.4**；rc.3 → rc.4 的 `src/types.ts`、`src/keys.ts` diff 为空，
  `ForgeProvider` 必需方法集合未变；2026-12-18 在 rc.4 checkout 上真实 `ForgeService`
  集成测试通过。
- **社区现状**：npm `dsh-forge-azure` **404**（2026-12-19 发布前查询；0.1.4 由 2026-12-18-rc4 发布流程首发）；GitHub 仅检索到
  [`yishao1224-design/dsh-forge-azure`](https://github.com/yishao1224-design/dsh-forge-azure)
  （0★，2026-11-23 创建，README 自述“未经真实环境验证”的**只读** provider；包名
  `@local/dsh-forge-azure`，`private: true`，面向 DSH 0.2.3-alpha.2，未发 npm）。
  与本项目不是重复实现：本项目面向 0.3.x，补齐写路径，并采用不同的配置/令牌约定；
  两边仓库标识约定一致，变更请求 key 可互操作（§1.3）。
- **实现范围**：`ForgeProvider` 全部必需方法 + 可选 `fetchChecks`、`readDescription`、
  `snapshotBatchSize`。`markReady` / `merge` 按官方 7.1 REST 文档实现并通过 mock 验证；
  viewer 列表、review 线程读写、activity、状态变更、auto-merge、viewed、提交/比较、
  rerun、请求评审、更新分支等明确省略（§2.2）。
- **测试**：`npm test` **79/79 通过**（6 个测试文件、19 个 suite；含 8 项真实 DSH
  `ForgeService` + Cordis 集成）。mock 只绑定 `127.0.0.1`，不访问真实 Azure；不含真实 PAT。
- **未验证**：真实 Azure 账号/PAT 下的读写（尤其 `PATCH isDraft=false`、PATCH completion、
  policy evaluations 预览端点、accounts 就绪探测）、DSH profile 安装启动、Web UI 渲染（§5.4）。

---

## 1. 研究核实（2026-12-18）

### 1.1 官方 `ForgeProvider` 契约与 gitee 参考实现

依据：

- `/home/yy/deepseek-harness/packages/experimental/forge/src/types.ts`（2026-12-18 复核时 checkout 为 0.3.0-rc.4 `9e7a095561`；rc.3 `d87fa15ef2` 为最初研究基线）
- `/home/yy/deepseek-harness/packages/experimental/forge/src/keys.ts`、`index.ts`
- `/mnt/d/Projects/dsh/_work/dsh-forge-gitee`（已有 Gitee provider 的实现与测试模式，只读参考）
- npm tarball `@deepseek-ai/dsh-experimental-forge@0.3.0-rc.4`（`npm pack` 到 `/tmp` 核对）

**必需方法（rc.3 与 rc.4 相同）**：`repositoryFromRemote`、`changeRequestFromUrl`、
`changeRequestUrl`、`fetch`、`findByHead`、`readiness`、`markReady`、`merge`、`diff`、
`fileText`、`fileUrl`，以及字段 `forge`、`hosts`、`label`、`changeRequestNoun`。

**可选方法**：`viewer`/`listForViewer`/`countForViewer`、`readDescription`、`readActivity`、
`addComment`、`submitReview`、`readReview`、`writeReview`、`fetchBriefs`、`fetchChecks`、
`changeState`、`setAutoMerge`、`commits`、`compare`、`mergeBase`、`viewedFiles`、`setViewed`、
`rerunChecks`、`requestReviews`、`reviewerCandidates`、`updateBranch`、`snapshotBatchSize`、
`briefBatchSize`。

其他契约事实：

- 注册表按 **forge family** 与 **host（大小写不敏感）** 去重；一个 provider 只服务一个 forge family，
  同一个 host 不能被两个 family 注册。
- `changeRequestKey` 的格式为 `<forge>:<host>/<owner>/<name>#<number>`，**整体小写**。
- 省略的可选方法不会出现在 provider 类上；真实 `ForgeService` 对它们返回
  `unsupported` / `failed`，集成测试逐项断言（`test/plugin.test.mjs`）。
- Gitee 参考实现模式：零依赖、纯 ESM、`cordis.patch.yml` bundle、`src/index.js` 导出
  `name`/`inject`/`apply`、用真实 checkout 的编译产物做集成测试。本项目沿用这些模式，
  但实现与映射为独立编写。

### 1.2 Azure DevOps API 事实

#### 认证

- Azure DevOps REST 支持 PAT 作为 **HTTP Basic**：用户名留空，密码为 PAT，即
  `Authorization: Basic base64(":" + PAT)`。
- 本项目默认从环境变量 **`AZURE_DEVOPS_TOKEN`** 读取（可用 `tokenEnv` 改名），也接受
  配置项 `token`。每次请求时读取环境变量，轮换 PAT 后下一次请求即生效。
- PAT 只在 `Authorization` 头中发送；不进入 URL、日志、错误消息。重定向不跟随（Azure 的
  登录跳转 203/3xx 视为 token 被拒绝）。

#### 组织 / 项目 / 仓库三层 → `ForgeRepository`

DSH 的 `ForgeRepository` 只有 `forge`、`host`、`owner`、`name` 四个字段，Azure 需要
**organization / project / repository** 三层。约定：

| DSH 字段 | Azure 值 |
|---|---|
| `forge` | `azure` |
| `host` | `dev.azure.com`（规范化 host） |
| `owner` | `<organization>/<project>`（**两段，斜杠分隔**） |
| `name` | `<repository>` |

例：`https://dev.azure.com/acme/Web%20Shop/_git/store` →
`{ forge: 'azure', host: 'dev.azure.com', owner: 'acme/Web Shop', name: 'store' }`；
key 为 `azure:dev.azure.com/acme/web shop/store#7`（DSH 统一小写）。
`owner` 必须恰好含一个 `/`；URL 构造时每一段分别 percent-encode（空格→`%20`）。

这个约定与社区已有实现一致，因此同一仓库在本项目与其实现中产生相同 key。

支持的 Git remote 输入（均已测试，见 `test/urls.test.mjs`）：

- `https://dev.azure.com/<org>/<project>/_git/<repo>`（可带 `user@`、`.git`、尾斜杠）
- `https://dev.azure.com/<org>/_git/<repo>`（项目名与仓库名相同时的短形式；project=repo）
- 旧式 `https://<org>.visualstudio.com/<project>/_git/<repo>`
- 旧式 `https://<org>.visualstudio.com/DefaultCollection/<project>/_git/<repo>`
- SSH `git@ssh.dev.azure.com:v3/<org>/<project>/<repo>`（含 `ssh://` 形式）
- 旧式 SSH `git@vs-ssh.visualstudio.com:v3/<org>/<project>/<repo>`（含 `ssh://` 形式）

**旧式 `*.visualstudio.com` 支持方式**：只作为**输入**接受，organization 从主机名取得，
输出统一规范化为 `host: 'dev.azure.com'`、`owner: '<org>/<project>'`。provider 不注册
`*.visualstudio.com` 为主机；配置里写旧式 host 会报错，请配置 `dev.azure.com`。
`hosts` 可配置；自定义 host（同 `/<org>/<project>/_git/<repo>` 形状）可作为规范 host 使用。
没有实现 Azure DevOps Server / on-prem 的 `/{collection}/...` 形态（§5）。

#### Web URL

- PR：`https://dev.azure.com/{org}/{project}/_git/{repo}/pullrequest/{id}`
  （实现也接受 `?_a=files`、尾斜杠、旧式 host URL；`changeRequestUrl` 生成规范形式）
- 文件：`https://dev.azure.com/{org}/{project}/_git/{repo}?path=%2F<path>&version=GC<commit>&_a=contents`
- 仓库：`https://dev.azure.com/{org}/{project}/_git/{repo}`

#### 使用的 REST 端点（API 版本来自 Microsoft Learn；均带 `api-version`）

| 用途 | 方法与路径（相对 `https://dev.azure.com`；`apiBaseUrl` 可替换 origin） | api-version |
|---|---|---|
| PR 详情 | `GET /{org}/{project}/_apis/git/repositories/{repo}/pullrequests/{id}` | `7.1` |
| PR 列表（按 head 查找） | `GET .../repositories/{repo}/pullrequests?searchCriteria.status=active&searchCriteria.sourceRefName=refs/heads/{branch}&$top={n}` | `7.1` |
| 仓库详情（defaultBranch） | `GET .../repositories/{repo}` | `7.1` |
| PR 状态（checks） | `GET .../pullrequests/{id}/statuses` | `7.1` |
| PR 线程 | `GET .../pullrequests/{id}/threads` | `7.1` |
| PR 标签 | `GET .../pullrequests/{id}/labels` | `7.1` |
| 分支策略评估 | `GET /{org}/{project}/_apis/policy/evaluations?artifactId=vstfs:///CodeReview/CodeReviewId/{projectId}/{prId}&includeNotApplicable=true&$top=100&$skip=0` | `7.1-preview.1` |
| 两个提交间的变更文件 | `GET .../repositories/{repo}/diffs/commits?diffCommonCommit=true&baseVersion={c}&baseVersionType=commit&targetVersion={c}&targetVersionType=commit&$top=100&$skip=0` | `7.1` |
| 某提交的文件内容 | `GET .../repositories/{repo}/items?path=/{path}&versionDescriptor.version={c}&versionDescriptor.versionType=commit&includeContent=true&includeContentMetadata=true&$format=json` | `7.1` |
| 更新 PR（draft / 完成合并） | `PATCH .../pullrequests/{id}` | `7.1` |
| 就绪探测（配置了 organization） | `GET /{org}/_apis/connectionData` | `7.1-preview.1` |
| 就绪探测（未配置 organization） | `GET https://app.vssps.visualstudio.com/_apis/accounts`（绝对 URL，不走 `apiBaseUrl`） | `7.1` |

关键响应字段（已核对的文档/社区事实）：

- PR：`status`（`active`/`completed`/`abandoned`）、`isDraft`、`title`、`description`、`sourceRefName`、
  `targetRefName`、`lastMergeSourceCommit.commitId`、`lastMergeTargetCommit.commitId`、
  `mergeStatus`（`notSet`/`queued`/`conflicts`/`succeeded`/`rejectedByPolicy`/`failure`）、
  `createdBy`、`reviewers[]`（含 `vote`、`isRequired`、`hasDeclined`、`isContainer`）、
  `forkSource`、`labels`、`closedDate`、`creationDate`、`completionQueueTime`、`repository.project.id`。
- PR 状态：`{ value: GitPullRequestStatus[] }`（文档示例为 `value` 包裹；实现同时接受裸数组），
  每项含 `id`、`state`（`succeeded`/`failed`/`error`/`pending`/`notApplicable`/`notSet`）、
  `description`、`context.{name,genre}`、`targetUrl`、`creationDate`、`updatedDate`。
- policy evaluation：`evaluationId`、`status`（`queued`/`running`/`approved`/`rejected`/`notApplicable`/`broken`）、
  `configuration.{isBlocking,isEnabled,isDeleted,type.displayName,settings.displayName}`、
  `startedDate`、`completedDate`。
- PR 线程：`status`（`active`/`pending`/`fixed`/`wontFix`/`closed`/`byDesign`）、
  `isDeleted`、`comments[].{commentType,content,publishedDate,isDeleted}`、`lastUpdatedDate`。
- 合并策略（`completionOptions.mergeStrategy`）：`noFastForward`、`squash`、`rebase`、`rebaseMerge`。
  完成合并时 PATCH body 使用 `status: 'completed'`、`lastMergeSourceCommit.commitId`（head 期望值）、
  `completionOptions.mergeStrategy`、`deleteSourceBranch`。
- PR 没有 `updatedAt` 字段，也没有变更行数；两者需要实现端近似（见 §2.3）。

#### 官方文档未直接提供、或本实现明确取舍的能力

- **没有统一 diff 补丁接口**：Azure 提供每文件内容与变更列表，没有 "raw unified diff"。
  本实现用 `diffs/commits` 取变更文件、`items` 读取两侧文本，再用本地 Myers 算法生成
  Git 风格统一补丁（`a/`、`b/` 前缀）。
- **closing issues**：Azure 的 PR work item 关联不会因合并自动关闭；本实现不把
  `workItemRefs` 冒充 `closingIssues`，固定为 `[]`。
- **auto-merge、状态变更（abandon/reopen）、viewer 列表、review 线程 API、addComment、
  requestReviews、rerun、update branch、viewed marks、commits/compare/mergeBase**：
  Azure 有部分对应 REST 能力（如 PR threads、votes、commits、auto-complete），
  但本 MVP 未实现，全部按契约省略（§2.2）。这不是“Azure 不支持”的断言。

### 1.3 市场核实（2026-12-18 抽样）

核实方式：npm registry 元数据与搜索 API、GitHub repositories 搜索 API、目标仓库
contents/raw 文件与 `package.json`。**“未发现”只代表本次抽样结果，不代表绝对不存在。**

| 查询 | 结果 |
|---|---|
| `GET https://registry.npmjs.org/dsh-forge-azure` | **HTTP 404**（2026-12-19 发布前查询，当时无此 npm 包） |
| npm search `dsh-forge-azure` / `azure devops dsh` | 未发现 Azure DevOps 的 DSH forge provider；命中的是 DSH 官方包、`@azure/*` SDK、无关包 |
| GitHub repo 搜索 `dsh-forge-azure` | **total_count = 1**，仅 `yishao1224-design/dsh-forge-azure` |
| GitHub repo 搜索 `azure devops deepseek harness forge` | **total_count = 1**，同一个仓库 |

`yishao1224-design/dsh-forge-azure` 事实（API + README/source 抽样）：

- 0★，2026-11-23 创建并推送，`main`，MIT 许可，未归档。
- 自述为 **read-only** Azure Repos provider；README 标注“未经真实环境验证”。
- `package.json`：`name: "@local/dsh-forge-azure"`、`private: true`、**devDependency
  `@deepseek-ai/dsh-experimental-forge: 0.2.3-alpha.2`**；没有 npm 发布证据。
- 令牌约定 `DSH_OKF_AZURE_TOKEN` / `DSH_OKF_GIT_TOKEN`；配置 `organizations`；支持
  viewer 列表（review-requested/authored/involved）、PR statuses + 分支策略 checks、
  线程与 review 讨论、标签/描述、diff、mergeBase、compare，基于 `diffs/commits` + items
  本地生成 diff。
- 明确不做写操作（合并/标记就绪直接失败）；快照 `additions`/`deletions` 恒为 0，
  `updatedAt` 使用推导值；只支持 `dev.azure.com`；未映射关联工作项。

与本项目的关系与差异：

| 维度 | 本项目 `dsh-forge-azure` | 社区 `yishao1224-design/dsh-forge-azure` |
|---|---|---|
| 目标 DSH | 0.3.0-rc.3 / rc.4 契约（2026-12-18 在 0.3.0-rc.4 checkout 真实 `ForgeService` 集成测试 79/79 通过；rc.3 早前亦通过） | 0.2.3-alpha.2 依赖；未在 0.3.x 验证 |
| 包身份 | `dsh-forge-azure@0.1.4`，bundle/库元数据，准备发布 | `@local/dsh-forge-azure`，`private: true` |
| 写路径 | `markReady`、`merge` 已实现并经 mock 验证 | 只读；写操作返回失败 |
| 读路径 | 必需方法 + `fetchChecks` + `readDescription` | 另含 viewer 列表、review 线程读取 |
| 令牌 | `AZURE_DEVOPS_TOKEN`（可配 `tokenEnv`；兼容 `token`） | `DSH_OKF_AZURE_TOKEN`/`DSH_OKF_GIT_TOKEN` |
| hosts | 可配置规范 host（默认 `dev.azure.com`）；旧式 host/SSH 归一化 | 只支持 `dev.azure.com`（旧式输入归一化） |
| 实现形态 | 零依赖纯 JS、esbuild 不需要；`src/` 直接运行 | TypeScript + tsdown 打包到 `lib/`，依赖 `diff` |
| 仓库标识 | `owner = <org>/<project>`，`name = repo`（同约定） | 同约定（key 可互操作） |

结论：**不是重复造轮子**——社区仓是只读、面向旧契约、非 npm 包；本项目补上 0.3.x
兼容、写路径、不同的安全/配置约定和可发布包元数据。社区仓在 viewer 列表与 review
线程读取上更完整；本项目不重复实现这些能力，测试中反而断言它们未实现。
调研时读过其公开源码/README 以核对 Azure 端点与已知限制；实现为独立编写，无代码复制。

市场引用：

- npm：<https://registry.npmjs.org/dsh-forge-azure>（2026-12-19 发布前 404）、<https://www.npmjs.com/package/dsh-forge-azure>
- GitHub 仓库：<https://github.com/yishao1224-design/dsh-forge-azure>
- 社区仓 `package.json`：<https://raw.githubusercontent.com/yishao1224-design/dsh-forge-azure/main/package.json>
- 社区仓 README：<https://raw.githubusercontent.com/yishao1224-design/dsh-forge-azure/main/README.md>
- Gitee 参考实现（本地只读）：`/mnt/d/Projects/dsh/_work/dsh-forge-gitee`

---

## 2. 实现范围

### 2.1 包结构

```text
dsh-forge-azure/
├── package.json                  # dsh-forge-azure@0.1.4；type module；MIT；dsh.bundle.patch；engines.dsh
├── cordis.patch.yml              # bundle patch：插入 id/name = forge-azure 的 provider 行
├── cordis.forge-registry.patch.yml  # 可选 overlay：仅插入 forge 注册表（无官方 forge bundle 时）
├── locale/{en,zh}.json           # Plugins 页的 title/description
├── icon.svg                      # 原创 SVG 图标（非 Azure 官方 logo）
├── src/
│   ├── index.js                  # Cordis 插件入口（name/inject/apply）+ 库导出
│   ├── provider.js               # AzureProvider（ForgeProvider 实现）
│   ├── config.js                 # 默认配置、校验、token 解析
│   ├── keys.js                   # changeRequestKey（与 DSH 0.3.x 对齐）
│   ├── urls.js                   # remote / PR URL、org/project/repo 映射与 URL 构造
│   ├── http.js                   # Azure REST 客户端（Basic PAT、脱敏、错误分类）
│   ├── failures.js               # 读/写失败 → ForgeFailure / ForgeActionFailure
│   ├── mapping.js                # PR → 快照/检查/描述映射
│   └── diff.js                   # Myers 行 diff + Git 风格统一补丁
├── test/
│   ├── mock-azure.mjs            # 回环 Azure REST mock（失败/延迟/head 竞态/完成响应丢失注入）
│   ├── fixtures.mjs              # 依据文档字段构造的 fixture
│   ├── dsh-host.mjs              # 定位本地 DSH checkout（DSH_ROOT 可覆盖）
│   ├── urls.test.mjs
│   ├── diff.test.mjs
│   ├── mapping.test.mjs
│   ├── provider.test.mjs
│   ├── actions.test.mjs
│   └── plugin.test.mjs           # 真实 DSH ForgeService + Cordis 集成
├── CHANGELOG.md
├── README.md
└── LICENSE
```

依赖：仅 Node 内置模块（`node:http`、全局 `fetch`、`Buffer`、`node:test`）；**零 npm 依赖**。

### 2.2 方法矩阵（对照 DSH 0.3.0-rc.3 / rc.4）

| `ForgeProvider` 方法 | 本包 | Azure 映射 / 说明 |
|---|---|---|
| `forge` / `hosts` / `label` / `changeRequestNoun` | ✅ | `azure`；默认 `['dev.azure.com']`（可配）；`Azure DevOps`；`pull-request` |
| `repositoryFromRemote` | ✅ | HTTPS/SSH/旧式 visualstudio.com/DefaultCollection；旧式归一化到 `dev.azure.com` |
| `changeRequestFromUrl` | ✅ | `https://dev.azure.com/<org>/<project>/_git/<repo>/pullrequest/<id>`；旧式 URL 归一化 |
| `changeRequestUrl` | ✅ | 同上规范 URL |
| `fileUrl` | ✅ | `?path=...&version=GC<commit>&_a=contents` |
| `fetch` | ✅ | 每 PR：PR 详情 + statuses + threads + policy evaluations；单 PR 失败 → `ForgeFailure`，不影响同批其他 PR |
| `snapshotBatchSize` | ✅（默认 4） | 每个快照约 4 个 REST 读，保守批大小 |
| `fetchChecks` | ✅（可选） | 复用完整快照读（策略分页受 `maxPolicyPages` 限制） |
| `readDescription` | ✅（可选） | PR 描述 + labels 端点（失败时回退到 PR 内联 labels）；`images: {}` |
| `findByHead` | ✅ | `searchCriteria.status=active&sourceRefName=refs/heads/<branch>`；排除仓库默认分支与 `forkSource` PR |
| `readiness` | ✅ | 无 token → `unauthenticated`；有 `organization` → `connectionData`；否则 → accounts API |
| `markReady` | ✅ | 读 PR；非 draft 直接成功；draft → `PATCH {isDraft:false}`；失败后回读对账 |
| `merge` | ✅ | 读 PR 校验 head；`PATCH {status:'completed', lastMergeSourceCommit, completionOptions}`；拒绝/不确定后回读对账 |
| `diff` | ✅ | 读 PR 校验 head；`diffs/commits` + `items` 本地生成补丁；head 不符 → `stale` |
| `fileText` | ✅ | `items` + `includeContent`；目录/缺失 → `not-found`；二进制 → `unavailable`；超限 → `too-large` |
| `viewer` / `listForViewer` / `countForViewer` | ❌ | 未实现；注册表声明“不读取 viewer 列表” |
| `readActivity` / `addComment` | ❌ | 未实现（线程读取只用于计数，不映射 activity） |
| `submitReview` / `readReview` / `writeReview` | ❌ | 未实现；快照不提供 review 线程读写能力 |
| `changeState` | ❌ | 未实现；因此快照不带 `stateChanges` |
| `setAutoMerge` | ❌ | 未实现；快照不带 `autoMerge` |
| `fetchBriefs` / `briefBatchSize` | ❌ | 省略；注册表自动用 `fetch` 快照作 brief |
| `commits` / `compare` / `mergeBase` | ❌ | 未实现；注册表按“不支持”语义处理（`mergeBase` 返回 `unsupported`） |
| `viewedFiles` / `setViewed` | ❌ | 未实现；`viewedFiles` 返回 `undefined` |
| `rerunChecks` | ❌ | 未实现；`canRerunChecks=false`、check `rerun=null` |
| `requestReviews` / `reviewerCandidates` | ❌ | 未实现；`canRequestReviews=false` |
| `updateBranch` | ❌ | 未实现；`branchUpdates=[]` |

> 省略的方法**不出现在 provider 类上**，由真实注册表按契约返回 `unsupported` / `failed`
> 或 `undefined`；`test/plugin.test.mjs` 逐项断言，非“假实现”。

### 2.3 快照字段映射与近似

| DSH 字段 | Azure 来源 / 规则 | 备注 |
|---|---|---|
| `ref` / `url` / `title` | 请求 ref；规范 PR URL；`title` | `url` 不用 API 返回的 REST url |
| `state` | `status`: `active→open`、`completed→merged`、`abandoned→closed` | 缺失/未知状态 → 快照失败 |
| `draft` | `isDraft === true` | |
| `author` | `createdBy.uniqueName`（回退 `displayName`） | null 若无 |
| `headBranch` / `headSha` / `baseBranch` | `sourceRefName` / `lastMergeSourceCommit.commitId` / `targetRefName`；去掉 `refs/heads/` | head 必须是完整 commit，否则快照失败 |
| `baseSha` | `lastMergeTargetCommit.commitId`（完整 commit 时） | 未提供时省略字段 |
| `additions` / `deletions` | **0 / 0** | Azure PR 不返回行数；**0 是“未报告”而不是“没有改动”** |
| `mergeability` | 仅 open：`mergeStatus=succeeded→mergeable`、`conflicts→conflicting`、其余 `unknown` | merged/closed → `unknown` |
| `mergeReady` | open && !draft && `mergeStatus=succeeded` && 所有 blocking 策略为 `approved`/`notApplicable` && 策略读完整 | 不代表当前用户有合并权限；策略读失败/分页截断 → `false` |
| `mergeMethods` | 配置，默认 `['merge','squash','rebase']` | 不查询仓库实际允许的策略；Azure 的 `rebaseMerge` 未暴露 |
| `branchUpdates` | `[]` | 未实现更新分支 |
| `reviewDecision` | 任一评审者 vote < 0 → `changes-requested`；否则有 required 评审者 vote=0 → `review-required`；否则有正 vote → `approved`；否则 `none` | 近似，不读分支策略中的评审要求细节 |
| `reviewers` | `reviewers[]` 去掉作者；`kind = isContainer ? team : user`；login=用户 `uniqueName` / 团队 `displayName`；`requested = verdict===null && hasDeclined!==true`；vote>0→approved、vote<0→changes-requested、0→null；`avatarUrl=null`、`codeOwner=false`、`reviewedSha=null` | 超过 `maxReviewers` → `reviewersTruncated=true`；头像需 Azure 会话，故不提供 URL |
| `checks` | ① PR statuses：同一 `context.genre/context.name` 保留 `id` 最大者；② policy evaluations：跳过 disabled/deleted；名称取 `settings.displayName` 或 `type.displayName` | PR status state：`succeeded→success`、`failed/error→failure`、`pending/notSet→pending`、`notApplicable→skipped`、其他→`neutral`；policy：`approved→success`、`rejected/broken→failure`、`running/queued→pending`、`notApplicable→skipped`，其他→`neutral`；`rerun=null` |
| `checksRollup` | 无 checks → `none`；有 pending → `pending`；否则有 failure/cancelled → `failure`；否则 `success` | pending 优先于 failure（与 GitHub combined status、Gitee provider 一致） |
| `checksTruncated` | 策略分页超过 `maxPolicyPages`，或 statuses/策略读失败（降级）时为 true | 读失败降级时也置 true，表示列表可能不完整 |
| `canRerunChecks` | `false` | |
| `unresolvedThreads` / `threadsTruncated` | 线程中“非 deleted、有非 deleted 的 text 评论（或无 commentType）、status 不属于 fixed/wontFix/closed/byDesign（无 status 视为 resolved）”的数量；线程读失败 → 0 且 `threadsTruncated=true` | 只计数，不映射线程内容；失败时 0 是下界 |
| `closingIssues` / `closingIssuesTruncated` | `[]` / `false` | Azure 合并不会因 work item 关联自动关闭；未映射 work items |
| `updatedAt` | 取以下合法 ISO 时间的最大者：`creationDate`、`closedDate`、`completionQueueTime`、各线程 `lastUpdatedDate`/评论 `publishedDate`、各 state 的 `updatedDate`/`creationDate`、策略评估 `completedDate`/`startedDate` | Azure PR 没有更新时间字段；这是推导值，不包含未读取的活动 |
| `closedAt` | open → `null`；否则 `closedDate`，缺失时回退 `completionQueueTime`，再缺省为 `null` | |
| `stateChanges` / `autoMerge` | **不出现** | 对应可选能力未实现 |

写操作的失败分类：

- 读失败 → `ForgeFailure`：401/203/3xx → `unauthenticated`；429/限流措辞 → `rate-limited`；
  404 → `not-found`；`too-large`；403/400/409/5xx/网络/超时/解析 → `unavailable`。
- 写前读失败 → `ForgeActionFailure`：`unauthenticated` 或 `failed`（绝不 `unknown`）。
- 写请求失败：401/203/3xx → `unauthenticated`；429 → `failed`；4xx → `failed`；
  网络/超时/5xx/解析/响应过大 → `unknown`（可能已生效）。
  `merge` 和 `markReady` 在失败后会回读对账（见 §2.4）。

关于补充读失败：PR 详情是必需的。`statuses` / `threads` / policy evaluations 中，
若失败码是 `unauthenticated`、`rate-limited`、`too-large`，整个快照返回该失败；
其他失败（如 403/404/5xx）降级：对应数据为空，并置 `checksTruncated` 或
`threadsTruncated=true`；policy 读失败还会使 `mergeReady=false`。

### 2.4 写操作语义

**`markReady(ref, signal)`**

1. 校验 ref 与 token；读 PR 详情。
2. `isDraft !== true` → 返回 `undefined`，不发 PATCH。
3. PR 非 active（如已 completed/abandoned）→ `failed`。
4. `PATCH .../pullrequests/{id}`，body `{"isDraft": false}`；若响应仍 `isDraft: true` → `failed`。
5. 写失败后回读：若已不是 draft → `undefined`；否则按写失败分类返回。

**`merge(ref, { method, headSha }, signal)`**

1. 校验 method 在 `mergeMethods` 内、`headSha` 为完整 commit、token 存在；读 PR。
2. 已 `completed` 且 head 与 `headSha` 相同 → `undefined`（幂等）；已合并但 head 不同 → `stale`。
3. 非 active → `failed`；当前 head 不等于 `headSha` → `stale`（不发写请求）。
4. `PATCH .../pullrequests/{id}`：
   ```json
   {
     "status": "completed",
     "lastMergeSourceCommit": { "commitId": "<headSha>" },
     "completionOptions": { "mergeStrategy": "noFastForward|squash|rebase", "deleteSourceBranch": false }
   }
   ```
   `lastMergeSourceCommit.commitId` 是 Azure 的期望 head 守卫：预读后若有人 push，Azure 会拒绝完成。
   不设置 `bypassPolicy`，不设置 `transitionWorkItems`。
5. 响应 `status=completed` 且 head 匹配 → `undefined`；否则回读对账：
   - completed 且 head 匹配 → `undefined`；completed 但 head 不同 → `stale`；
   - active 且 head 已变 → `stale`；abandoned → `failed`；
   - 否则按写失败分类（4xx → `failed`，不确定 → `unknown`）。

方法映射：`merge → noFastForward`、`squash → squash`、`rebase → rebase`。

### 2.5 与 DSH 插件 API 的匹配

- 契约按 `@deepseek-ai/dsh-experimental-forge` **0.3.0-rc.3** 实现，并与 rc.4 的
  `types.ts` 核对一致（2026-12-18 在 rc.4 checkout 真实 `ForgeService` 集成测试通过）；
  `package.json` 的 `engines.dsh` 为 `>=0.3.0-rc.3 <0.4.0`（strict semver 接受 `0.3.0-rc.4` 与 `0.3.0-rc.3`）。
- 键一致：`src/keys.js` 实现 `<forge>:<host>/<owner>/<name>#<number>`（全小写），
  `test/plugin.test.mjs` 用 checkout 编译产物中的 `changeRequestKey` 对照。
- Cordis 入口：`src/index.js` 导出 `name: 'forge-azure'`、`inject: ['forge']`、`apply`；
  `apply` 内 `ctx.forge.register(new AzureProvider(config))`，fiber dispose 时自动注销。
- **不是官方内置**：未修改 `/home/yy/deepseek-harness`；未合入官方 forge bundle；
  未安装到真实 profile。

---

## 3. 安装与配置

### 3.1 前提

- DSH 0.3.0-rc.3+（`<0.4.0`；含 0.3.0-rc.4）与 Node ≥24.9（本机实测 Node `v24.22.3`）。
- 已启用 forge 注册表（官方 forge bundle，或本包的可选 overlay）。
- Azure DevOps PAT：只读建议 *Code (Read)*；需要 `markReady`/`merge` 时需 *Code (Read & write)*。
  PAT 的细粒度 scope 未在真实账号上验证。
- PAT 只应放在环境变量中，不要写进提交的配置文件。

### 3.2 作为 DSH bundle 安装（npm 首发 / 本地目录）

> **0.1.4 由 2026-12-18-rc4 发布流程首发到 npm**（首版采用 token bootstrap（有效 `NPM_TOKEN`）；后续版本走 OIDC Trusted Publishing，需在 npm 包设置配置 trusted publisher: repo=PerryLink/dsh-forge-azure, workflow=release.yml, environment 空, permission=publish；本仓已含 `.github/workflows/release.yml`（当前版本存在性 guard + OIDC，见 PUBLISHING.md），详见 `PUBLISHING.md`）。本轮**未**在真实 profile 中执行安装与启动，以下为 DSH bundle 约定用法。

```bash
# 1) 设置 PAT（Windows PowerShell: $env:AZURE_DEVOPS_TOKEN = '<your PAT>'）
export AZURE_DEVOPS_TOKEN=...

# 2) 从本地目录安装 bundle（会 link 进该 profile）
dsh plugin add /absolute/path/to/dsh-forge-azure
```

也可在 Plugins 页用 “Add plugin” 安装本地目录。若尚未启用官方 forge bundle，再叠加本包的
`cordis.forge-registry.patch.yml`（例如通过 `dsh --patch`）；**不要**与已插入 id `forge`
的官方 bundle/补丁同时叠加，否则 Loader 会因重复 id 拒绝组合。

`cordis.patch.yml` 内容：

```yaml
- insert:
    - id: forge-azure
      name: dsh-forge-azure
      config:
        hosts:
          - dev.azure.com
```

### 3.3 作为库使用

```js
import { AzureProvider } from 'dsh-forge-azure'

const provider = new AzureProvider({
  hosts: ['dev.azure.com'],
  tokenEnv: 'AZURE_DEVOPS_TOKEN',
  organization: 'contoso', // 可选：用于就绪探测
})
ctx.forge.register(provider)
```

### 3.4 配置项（完整）

在 profile 的 `cordis.patch.yml` 中按 id 覆盖（会替换整个 `config` 块），或直接传给
`new AzureProvider(config)`：

```yaml
- id: forge-azure
  name: dsh-forge-azure
  config:
    hosts: [dev.azure.com]
    tokenEnv: AZURE_DEVOPS_TOKEN
    organization: contoso     # 可选，见 readiness
    timeoutMs: 15000
    maxConcurrentRequests: 4
    snapshotBatchSize: 4
```

| 设置 | 默认值 | 含义 |
|---|---|---|
| `hosts` | `['dev.azure.com']` | provider 服务的规范 host；不得写 `*.visualstudio.com` / `ssh.dev.azure.com`（它们只作为输入归一化）。可加同形状的自定义 host |
| `tokenEnv` | `AZURE_DEVOPS_TOKEN` | 存放 PAT 的环境变量名；每次请求读取 |
| `token` | 无 | 直接指定的 PAT（测试或临时使用；可能出现在 `--dump-config`，不推荐） |
| `organization` | 无 | 可选。readiness 探测 `connectionData` 的组织；有仓库身份不需要它。未设置时 readiness 走 accounts API |
| `apiBaseUrl` | 无 | 替换 `https://dev.azure.com` origin；保留 `/{org}/{project}/_apis/...` 路径。仅接受 https，loopback（localhost/127.0.0.1/::1）可用 http；不得含凭据/query/fragment。PAT 会发往该地址，仅配置可信地址 |
| `timeoutMs` | `15000` | 单次 HTTP 请求超时 |
| `maxOutputBytes` | `8388608` | 单个响应体上限 |
| `maxFileBytes` | `4194304` | `fileText` 单文件上限 |
| `maxDiffFiles` | `100` | 一个 diff 最多文件数 |
| `maxDiffBytes` | `4194304` | 一个 diff 读取的文本/补丁字节上限 |
| `maxDiffPages` | `20` | `diffs/commits` 最多页数（每页 100 条） |
| `snapshotBatchSize` | `4` | 注册表每次轮询调用 `fetch` 的最大 PR 数 |
| `maxConcurrentRequests` | `4` | 一个 `fetch` / diff 内并发请求上限 |
| `maxHeadResults` | `20` | `findByHead` 最多返回 PR 数（≤100） |
| `maxLabels` | `100` | `readDescription` 最多标签数 |
| `maxReviewers` | `50` | 快照最多评审者数；超出置 `reviewersTruncated` |
| `maxPolicyPages` | `5` | policy evaluations 最多页数（每页 100） |
| `mergeMethods` | `['merge','squash','rebase']` | 允许的合并方法与快照 `mergeMethods` 顺序；不支持其他值（含 Azure 的 `rebaseMerge`） |

`apiBaseUrl` 主要用于测试/代理/自托管形态；它仍要求 `/{org}/{project}/_apis/...` 路径，
因此**不能**直接指向 Azure DevOps Server 的 `/{collection}/{project}/_apis/...`（§5）。

### 3.5 令牌处理

- 默认环境变量 `AZURE_DEVOPS_TOKEN`；`token` 非空时优先（但会进入配置 dump，注意泄露面）。
- HTTP 头 `Authorization: Basic base64(":" + PAT)`；`X-TFS-FedAuthRedirect: Suppress`；
  `redirect: 'manual'`，不跟随登录跳转。
- 每次请求读取环境变量，轮换 PAT 无需重启。
- 错误消息只保留 Azure 响应里的 `message`（最多 400 字符），先移除 token、token 的 Basic
  base64 形态、`Basic ...` 字样与 HTML。
- 测试断言请求日志中没有 token 出现在任何 URL 中，且 `Authorization` 头始终为预期 Basic 值。

---

## 4. 测试与证据

### 4.1 运行

```bash
npm test
```

本机结果（2026-12-18；DSH checkout `0.3.0-rc.4` `9e7a095561`）：**79/79 通过**，19 suites，6 个测试文件；含 8 项真实 DSH
`ForgeService` 集成测试。若本地 checkout 缺失，集成测试会自动 skip（可设 `DSH_ROOT`）。

按 strict 与 `includePrerelease: true` 两种 semver 规则实测 `engines.dsh: >=0.3.0-rc.3 <0.4.0` 均接受 `0.3.0-rc.4` / `0.3.0-rc.3`，拒绝 `0.4.0-0`。

### 4.2 覆盖点

- **URL 身份**（`urls.test.mjs`）：现代 HTTPS、SSH、旧式 visualstudio.com（含
  DefaultCollection）、短形式、自定义 host、拒绝其他平台/畸形 URL、owner 约定、
  PR URL 往返、file URL、配置校验。
- **diff**（`diff.test.mjs`）：Myers 结果与 LCS 一致性随机校验、上下文 hunks、
  newline-only 变更、add/delete/rename/binary、`git apply --check` 验证（本机有 git 时）。
- **映射**（`mapping.test.mjs`）：快照字段、draft/conflict/merged、head 校验、策略与
  mergeReady、reviewDecision、reviewers 截断/作者排除、checks 最新 context、rollup、
  降级标志、描述/标签。
- **读路径**（`provider.test.mjs`）：PAT Basic 头与 URL 无 token；无 token 不发请求；
  401/203/302 → unauthenticated；单 PR 失败隔离；404/429/500/400/超时/too-large 分类；
  statuses/threads/policy 降级与致命失败；`fetchChecks`；`readDescription`（含 labels 回退）；
  `fileText`（二进制/缺失/非法路径/超限）；`diff`（完整补丁、stale、base 回退、超限、失败）；
  `findByHead`（过滤 fork/默认分支）；`readiness`（connectionData、匿名身份、错误 token）；
  abort。
- **写路径**（`actions.test.mjs`）：markReady 成功/无操作/非 active/无 token/401/404/
  500/403；merge 三种策略映射、非法方法、stale、幂等、abandoned、预读失败、500/403/409、
  预读后 head 竞态 → stale、**写已生效但响应 500 → 回读确认为成功**。
- **真实集成**（`plugin.test.mjs`）：checkout 的 `ForgeService` + Cordis 注册、`describe`、
  key 与 DSH 对照、`watch` 轮询交付快照、`readiness`、`findByHead`、`diff`、`fileText`、
  `readDescription`、`fetchChecks`、`markReady`、`merge`、未实现能力返回 unsupported/failed、
  dispose 注销、配置校验、无 token 快照失败。

### 4.3 非验证性说明

- mock 只监听 `127.0.0.1` 的临时端口；测试不会解析/连接 `dev.azure.com` 或
  `app.vssps.visualstudio.com`。
- 测试使用假 PAT（`azure-test-pat`）；仓库与工作区中没有真实 Azure 凭据。
- `git apply` 测试只读本地 `git` 二进制，不联网；git 缺失时该测试 skip。
- 没有测试真实 Azure 账号、真实 PAT、真实写操作或真实组织策略/检查。

---

## 5. 限制、未实现与未验证

### 5.1 明确未实现 / 未映射

- **viewer 列表**（`viewer`/`listForViewer`/`countForViewer`）：无，因此 DSH「代码评审」页
  不会列出 Azure PR；仅通过 URL/remote 与会话关联使用。
- **活动**（`readActivity`）、评论（`addComment`）、review 读取/写入/提交
  （`readReview`/`writeReview`/`submitReview`）：未实现。线程只在快照中计数，
  `unresolvedThreads` 不附带线程内容。
- **状态变更**（`changeState`：close/reopen/draft/ready 的完整集合）、**自动合并**
  （`setAutoMerge`）：未实现；快照不带 `stateChanges`/`autoMerge`。
- **commits / compare / mergeBase**：未实现。
- **viewed marks**、**rerun checks**、**请求评审**、**更新 head 分支**：未实现。
- **fetchBriefs**：未实现；注册表自动用完整快照。
- **关联工作项 / closingIssues**：未映射（固定空数组）。
- **Webhook**：无；依赖 `ctx.forge` 轮询。
- **旧式 host 的服务**：旧式 `*.visualstudio.com` 只作为输入归一化；不作为
  `ForgeProvider.hosts` 返回/注册。
- **Azure DevOps Server / on-prem / 非默认 collection**：不支持；`apiBaseUrl` 只替换 origin，
  路径形状仍是 `/{org}/{project}/_apis/...`。

### 5.2 近似与已知风险

1. **无真实账号验证**：所有 API 行为来自 Microsoft Learn 7.1/7.1-preview.1 文档、
   社区实现交叉核对与本地 mock。尤其是：
   - `PATCH .../pullrequests/{id}` `{"isDraft": false}` 发布 draft：官方请求体定义含
     `isDraft`，但 “properties that can be updated” 列表未列它；第三方集成文档也使用
     `isDraft=false`。真实行为待验证。
   - `PATCH` 完成合并 + `lastMergeSourceCommit` 的真实竞态/拒绝码。
   - policy evaluations 的 `7.1-preview.1` 端点与真实响应形状（本实现同时接受裸数组与
     `{value:[...]}`）。
   - `connectionData` 的 `7.1-preview.1` 路径与匿名全零身份行为。
2. **readiness 的 accounts 分支未经 mock 测试**：未配置 `organization` 时，探测
   `https://app.vssps.visualstudio.com/_apis/accounts?api-version=7.1`（绝对 URL，安全、
   但需外网）。配置 `apiBaseUrl` 的测试/代理环境若不配 `organization`，该探测仍走真实
   accounts host；建议 readiness 场景配置 `organization`。`apiBaseUrl` 不重定向 accounts 探测。
3. **`mergeReady` 是近似**：只使用 mergeStatus + blocking policy evaluations；
   不读取当前用户权限（Azure 在写入时强制），不把原始 PR statuses 当作合并门禁。
   策略读失败/分页截断时保守设为 `false`。非阻塞策略失败不影响它。
4. **`reviewDecision` 是启发式**：基于 reviewers 的 vote/isRequired；不解析分支策略中的
   具体评审者要求或 reset 规则。
5. **reviewers 身份近似**：用户 login 取 `uniqueName`（常为邮箱），团队取 `displayName`；
   云端团队的真实 `organization/slug` 未解析；`avatarUrl`、`reviewedSha` 为 null；
   `requested` 基于 vote=0 且未拒绝；`codeOwner` 固定 false。
6. **additions/deletions 恒 0**：Azure 不返回；不能据此判断“无改动”。
7. **updatedAt 是推导值**：Azure PR 无更新时间；评论/活动可能未被读取或未包含
   （例如未映射的 activity 不会刷新它）。
8. **checks 的语义混用**：同时展示 PR statuses 与分支策略评估；PR statuses 不一定阻断合并。
   `checksTruncated=true` 在读失败降级时也出现（表示可能不完整，而非仅“host 报告更多”）。
   `checksRollup` 采用 pending 优先；若调用方期望 failure 优先，需要在展示层再判断。
9. **threads**：只计数；系统线程/已删除线程忽略；`status` 缺省视为 resolved；
   `active`/`pending` 计为未解决。线程读失败时 `unresolvedThreads=0` 只是下界。
10. **diff 质量与成本**：逐文件读两侧内容（约 2 请求/文件 + `diffs/commits` 页），大 PR 慢；
    `maxDiffFiles`/`maxDiffBytes`/`maxDiffPages` 触发 `too-large`。补丁为本地 Myers，
    未包含 index/行模式变更；二进制用 `Binary files ... differ`；路径按原样输出
    （不处理 Git 特殊引号/转义规则）；rename 只使用 `sourceServerItem`/`originalPath`；
    子模块/目录跳过；极端大小变更会退化为整文件替换 hunk（仍是有效统一补丁）。
    `fileText` 二进制返回 `unavailable`；目录/缺失为 `not-found`。
11. **`findByHead`**：依赖 Azure 的 `searchCriteria.sourceRefName` 过滤；本地再检查
    `sourceRefName`、`forkSource` 与默认分支。若服务端忽略过滤，结果可能不完整；
    只返回 active PR。
12. **PR statuses 分页**：未发现分页参数/响应封装；一次读取全部，若 Azure 实际截断，
    当前无法感知。policy evaluations 有 `$top/$skip` 分页（最多 `maxPolicyPages`）。
13. **旧式 URL 归一化**：只验证了 URL 解析（测试），未在真实旧式组织验证。
14. **合并方法**：不查询仓库允许的合并策略；`mergeMethods` 是配置值。Azure 的
    `rebaseMerge` 未映射；`merge → noFastForward` 不删除源分支（显式 `deleteSourceBranch:false`）。
15. **托管与发布**：GitHub 仓库 `PerryLink/dsh-forge-azure` 已存在；**0.1.4 由 2026-12-18-rc4 发布流程首发到 npm**（首版 token bootstrap；后续 OIDC Trusted Publishing，需配置 trusted publisher: repo=PerryLink/dsh-forge-azure, workflow=release.yml, environment 空, permission=publish；release.yml 已含（当前版本存在性 guard））。未在隔离 profile
    做 `dsh` 启动/安装/UI 渲染验证（本轮无真实凭据，也未触碰真实 `~/.dsh`）。

### 5.3 请求成本

每次 `fetch`（轮询）= 1 次 PR 详情 + 1 次 statuses + 1 次 threads + 1 次 policy
evaluations（可能多页）= 4+ 次请求；每批最多 `snapshotBatchSize=4` 个 PR 并发整体受
`maxConcurrentRequests=4` 约束。`diff` = 1 次 PR + `diffs/commits` 页 + 2 × 文件数
（add/delete 为 1 次）items 请求。`findByHead` = 1 次仓库详情 + 1 次 PR 列表。
`readDescription` = 1 次 PR + 1 次 labels。`markReady` = 1 次 PR +（draft 时）1 次 PATCH；
`merge` = 1 次 PR + 1 次 PATCH（+ 对账回读）。PAT 限额取决于组织，未实测。

### 5.4 未验证清单

1. 真实 Azure DevOps 组织/PAT：读路径（PR/statuses/threads/policy/labels/items/diffs）
   与写路径（`PATCH isDraft`、完成合并、head 竞态拒绝码）。
2. 真实 `app.vssps.visualstudio.com` accounts 就绪探测（未配置 organization 的分支）。
3. 真实 policy evaluations 响应是否为裸数组或 `{value}`，预览端点的可用性/限额。
4. 真实 PR statuses 是否可能分页、`notApplicable` 大小写与字段值。
5. 真实 diff 大文件/二进制/rename/删除的 `diffs/commits` 响应细节与
   `allChangesIncluded` 语义（按文档/社区实现建模）。
6. DSH profile 安装、forge bundle 组合、Web UI 渲染、`cordis.patch.yml` 在真实
   Loader 中的加载（本轮只做了真实 `ForgeService` + Cordis 单元集成）。
7. 与社区 Azure 仓库同时安装的互操作（同为 forge family `azure`，注册表会因 family
   重复拒绝同时注册，二选一）。

---

## 6. 安全边界

- **凭据**：PAT 仅来自 `AZURE_DEVOPS_TOKEN`（可配 `tokenEnv`）或显式 `config.token`；
  不读取任何真实用户目录/真实 `~/.dsh`；测试使用假 PAT。
- **传输**：仅向 HTTPS origin 发送 PAT；`apiBaseUrl` 允许 http 仅限 loopback（测试），
  非 loopback http 在配置解析时拒绝；`apiBaseUrl` 不得携带用户名/密码/query/hash。
  PAT 会发往配置的 `apiBaseUrl`，因此只应配置可信 origin。
- **不跟随重定向**：`redirect: 'manual'`，Azure 的 203/3xx 登录跳转按
  `unauthenticated` 处理，不发送 token 到跳转目标。
- **日志/错误**：不记录请求头或 token；错误消息经过 token/base64/Basic 形态移除，
  HTML 丢弃，截断到 400 字符。测试断言 URL 中不出现 token。
- **不落盘**：provider 不写 PAT；直接写进配置的 `token` 可能被 `--dump-config` 输出，
  文档建议用环境变量。
- **写操作**：`markReady`/`merge` 只在显式调用时发出 PATCH；不自动合并、不绕过策略、
  不删除源分支、不尝试自动重试写请求；不确定结果需调用方在 host 上核对。
- **作用域**：只创建/修改本仓（`/mnt/d/Projects/dsh/plugins/dsh-forge-azure`）；未改 DSH 源码、
  其他仓库或真实 profile；发布由主代理 2026-12-18-rc4 流程执行，本开发子代理未 push/tag/publish。

---

## 7. 复跑与文件索引

```bash
npm test                 # 79 项测试（DSH checkout 缺失时自动跳过集成项）
```

| 入口 | 用途 |
|---|---|
| `package.json` | bundle 清单、engines、exports、脚本 |
| `cordis.patch.yml` | 只插入 `forge-azure` provider 行（需注册表已启用） |
| `cordis.forge-registry.patch.yml` | 可选：仅插入 `forge` 注册表行 |
| `src/index.js` | Cordis 入口 + 库导出 |
| `src/provider.js` | `AzureProvider`（ForgeProvider 实现） |
| `src/http.js` / `src/failures.js` | REST 客户端、脱敏、错误到 DSH failure 的映射 |
| `src/urls.js` / `src/mapping.js` / `src/diff.js` | 身份/映射/补丁生成 |
| `test/mock-azure.mjs` | 回环 mock；支持失败、延迟、head 竞态、完成响应丢失；记录脱敏请求 |
| `test/plugin.test.mjs` | 真实 DSH 0.3.0-rc.x `ForgeService` + Cordis 集成 |
| `CHANGELOG.md` | 版本与 DSH 兼容性变更记录 |
| `README.md` | 本研究/实现/限制文档 |

---

## 8. 参考来源

DSH（本机 checkout `/home/yy/deepseek-harness`，0.3.0-rc.4，`9e7a095561`；最初研究基线为 rc.3 `d87fa15ef2`）：

- `packages/experimental/forge/src/types.ts`、`src/keys.ts`、`src/index.ts`、`package.json`
- `packages/experimental/forge-github/src/{provider.ts,graphql.ts}`、
  `packages/experimental/forge-gitlab/src/{provider.ts,status.ts,urls.ts}`
- `packages/experimental/forge-bundle/`、`docs/subsystems/forge.md`
- npm `@deepseek-ai/dsh-experimental-forge@0.3.0-rc.4`（`src/types.ts`/`src/keys.ts` 与 rc.3 对比，diff 为空）
- 参考实现：`/mnt/d/Projects/dsh/_work/dsh-forge-gitee`（`src/*`、`test/*`、`README.md`）

Azure DevOps / Microsoft Learn（2026-12-18 访问）：

- [Pull Requests - Get Pull Request (7.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-requests/get-pull-request?view=azure-devops-rest-7.1)
- [Pull Requests - Get Pull Requests (7.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-requests/get-pull-requests?view=azure-devops-rest-7.1)
- [Pull Requests - Update (7.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-requests/update?view=azure-devops-rest-7.1)
- [Pull Request Statuses - List (7.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-statuses/list?view=azure-devops-rest-7.1)
- [Pull Request Threads - List (7.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-threads/list?view=azure-devops-rest-7.1)
- [Pull Request Labels - List (7.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-labels/list?view=azure-devops-rest-7.1)
- [Policy Evaluations - List (7.1-preview.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/policy/evaluations/list?view=azure-devops-rest-7.1)
- [Diffs - Get (7.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/diffs/get?view=azure-devops-rest-7.1)
- [Items - Get (7.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/items/get?view=azure-devops-rest-7.1)
- [Accounts - List (7.1)](https://learn.microsoft.com/en-us/rest/api/azure/devops/account/accounts/list?view=azure-devops-rest-7.1)
- [Use personal access tokens - Azure DevOps](https://learn.microsoft.com/en-us/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate?view=azure-devops)

社区/市场：

- [yishao1224-design/dsh-forge-azure](https://github.com/yishao1224-design/dsh-forge-azure)
- [npm registry: dsh-forge-azure（2026-12-19 发布前 404）](https://registry.npmjs.org/dsh-forge-azure)
- [npm registry: @deepseek-ai/dsh-experimental-forge](https://registry.npmjs.org/@deepseek-ai/dsh-experimental-forge)
- [dsh-forge-gitee（参考实现）](https://github.com/PerryLink/dsh-forge-gitee)

---

*状态：本地 MVP 定稿（2026-12-18）；0.1.4 为 DSH 0.3.0-rc.4 兼容/验证轮，**由 2026-12-18-rc4 发布流程首发到 npm**（首版 token bootstrap；后续 OIDC Trusted Publishing 需配置 trusted publisher: repo=PerryLink/dsh-forge-azure, workflow=release.yml, environment 空, permission=publish；本仓当前缺 `release.yml`）。未真实账号验证；发布动作由主代理流程执行，本开发子代理未 push/tag/publish；
等待后续真实组织验证或扩展 viewer/review 能力。*
