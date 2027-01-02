<div align="center">

# dsh-forge-azure

**DSH 0.4.x 向け Azure DevOps Repos（dev.azure.com）Forge プロバイダプラグイン**

DSH 0.4.x · v0.1.7 · Forge Provider · ランタイム依存なし

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · **日本語** · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-azure`（Cordis ID：`perrylink-forge-azure`）は、DSH 0.4.x の `ctx.forge` レジストリ向け Azure DevOps Repos（`dev.azure.com`）プロバイダです。3 階層の `<organization>/<project>/<repository>` を正規化し、PR 状態・ポリシーチェック・差分・ファイル参照および `markReady` / `merge` を提供します。

## 主な機能

- **3 階層座標マッピング**：`dev.azure.com` および旧 `.visualstudio.com` リモート・PR URL を `owner: '<organization>/<project>'`、`name: '<repository>'` へ正規化します。
- **必須 `ForgeProvider` API 完備**：PR 参照、差分、ファイル取得、`markReady`、`merge` をすべて実装しています。
- **拡張フック対応**：`fetchChecks`、`readDescription`、`snapshotBatchSize` を提供します。
- **安全な PAT 認証**：`AZURE_DEVOPS_TOKEN` を `Authorization: Basic` で送信し、リダイレクトを拒否（`redirect: 'manual'`）、ログから機密を自動マスクします。

## 統合インタフェース

| レイヤ | 対応メソッド | 説明 |
| --- | --- | --- |
| 座標解析 | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | `dev.azure.com` リモートと PR URL を `ForgeRepository` に変換します。 |
| 読取・ファイル | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | PR 状態・マージ可否・差分・リポジトリファイルを取得します。 |
| 書込操作 | `markReady`, `merge` | ドラフト PR の解除および `merge` / `squash` / `rebase` を実行します。 |
| 任意拡張 | `fetchChecks`, `readDescription`, `snapshotBatchSize` | ポリシーチェック・PR 説明・スナップショット並列幅を提供します。 |

## インストール

動作要件：DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`、Node.js `^24.22.3 || >=26.13.1`（純 ESM、ランタイム依存なし）。

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

環境変数 `AZURE_DEVOPS_TOKEN` に必要最小限の Code 権限 PAT を設定してください。`ctx.forge` が未有効な場合は同梱の `cordis.forge-registry.patch.yml` も併用できます。

## 設定

| キー | デフォルト | 説明 |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | 許可する Azure DevOps ホスト一覧。 |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | Azure DevOps PAT を格納する環境変数名。 |
| `organization` | `undefined` | 任意のデフォルト組織名。 |
| `apiBaseUrl` | `undefined` | テスト・ゲートウェイ用のカスタム REST API ベース URL。 |
| `timeoutMs` | `15000` | API リクエストごとのタイムアウト（ミリ秒）。 |

その他の制限・ページング設定は [docs/configuration.md](docs/configuration.md) を参照してください。

## セキュリティとプライバシー

- **認証情報の保護**：トークンは `Authorization: Basic` ヘッダのみで使用し、URL・ログへ出力せず自動リダイレクトも遮断します。
- **検証範囲**：ローカルモック HTTP および実 DSH `ForgeService` 結合テストは全件合格しています。本番 Azure DevOps 組織での実書込は未検証のため、検証用リポジトリで事前確認してください。
- **対象範囲**：クラウド版 `dev.azure.com` を標準対象としています。

## ドキュメントとライセンス

- 中国語マーケット概要：[docs/MARKET-zh.md](docs/MARKET-zh.md)
- 英語マーケット概要：[docs/MARKET-en.md](docs/MARKET-en.md)
- スクリーンショット計画：[docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- 設定詳細・エコシステム：[docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- ライセンス：Apache-2.0（[LICENSE](LICENSE) 参照）
