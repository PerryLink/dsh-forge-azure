<div align="center">

# dsh-forge-azure

**面向 DSH 0.4.x 的 Azure DevOps Repos（dev.azure.com）程式碼託管轉接器**

DSH 0.4.x · v0.1.7 · Forge Provider · 零執行期依賴

[简体中文](README.md) · [English](README-en.md) · **繁體中文** · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-azure`（Cordis ID：`perrylink-forge-azure`）為 DeepSeek Harness（DSH）0.4.x 的 `ctx.forge` 註冊表實作 Azure DevOps Repos（`dev.azure.com`）轉接器，支援三層 `<organization>/<project>/<repository>` 座標映射、PR 狀態與策略檢查讀取、差異/檔案查詢，以及 `markReady` 與 `merge`。

## 核心能力

- **三層 Azure 倉庫座標映射**：自動將 `dev.azure.com` 與舊版 `.visualstudio.com` 遠端位址及 PR 連結正規化為 `owner: '<organization>/<project>'` 與 `name: '<repository>'`。
- **完整 `ForgeProvider` 介面**：實作所有必需的 PR 讀取、差異、檔案查詢、`markReady` 與 `merge` 方法。
- **檢查與描述擴充**：支援 `fetchChecks`、`readDescription` 與 `snapshotBatchSize`。
- **強化 PAT 驗證**：透過 `AZURE_DEVOPS_TOKEN` 傳送 `Authorization: Basic` 標頭，停用自動重導向（`redirect: 'manual'`）並自動遮蔽日誌憑證。

## 整合能力一覽

| 整合層 | 支援方法 | 說明 |
| --- | --- | --- |
| 座標解析 | `repositoryFromRemote`、`changeRequestFromUrl`、`changeRequestUrl` | 將 `dev.azure.com` 遠端位址與 PR 連結映射為 `ForgeRepository`。 |
| 唯讀查詢 | `fetch`、`findByHead`、`readiness`、`diff`、`fileText`、`fileUrl` | 讀取 PR 狀態、可合併性、差異與倉庫檔案內容。 |
| 寫入操作 | `markReady`、`merge` | 將草稿 PR 標記為就緒並執行 `merge` / `squash` / `rebase`。 |
| 可選擴充 | `fetchChecks`、`readDescription`、`snapshotBatchSize` | 提供策略檢查結果、PR 描述與批次大小控制。 |

## 安裝

環境需求：DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`，Node.js `^24.22.3 || >=26.13.1`（純 ESM，零執行期依賴）。

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

請匯出具備最低必要 Code 權限的 `AZURE_DEVOPS_TOKEN`；若工作區尚未啟用 `ctx.forge`，可同時套用 `cordis.forge-registry.patch.yml`。

## 配置說明

| 鍵 | 預設值 | 說明 |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | 允許匹配的 Azure DevOps 主機清單。 |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | 存放 Azure DevOps PAT 的環境變數名稱。 |
| `organization` | `undefined` | 可選預設組織名稱。 |
| `apiBaseUrl` | `undefined` | 可選自訂 REST API 基礎位址（測試或閘道用途）。 |
| `timeoutMs` | `15000` | 單次 API 請求逾時時間（毫秒）。 |

其餘限流、分頁與合併選項見 [docs/configuration.md](docs/configuration.md)。

## 安全與隱私邊界

- **憑證隔離與遮蔽**：權杖僅透過 `Authorization: Basic` 標頭傳送，不寫入 URL 或錯誤日誌，且停用 HTTP 自動重導向。
- **驗證邊界**：本地 Mock HTTP 與真實 DSH `ForgeService` 整合測試皆已通過；尚未於正式 Azure DevOps 組織執行線上寫入驗證，請先於測試倉驗證。
- **適用範圍**：預設針對雲端 `dev.azure.com`。

## 文件與授權

- 簡體中文市場說明：[docs/MARKET-zh.md](docs/MARKET-zh.md)
- English Market Brief: [docs/MARKET-en.md](docs/MARKET-en.md)
- 截圖分鏡與擷取規劃：[docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- 詳細設定與家族生態：[docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- 授權條款：Apache-2.0，見 [LICENSE](LICENSE)
