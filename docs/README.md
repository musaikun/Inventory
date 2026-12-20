---
summary: docs 全体の索引・正本の表・情報の優先順位
status: 索引
reviewed: 2026-12-11
---

# ドキュメント案内


このファイルを `docs/` 全体の唯一の総合索引とします。**今の状況は `node scripts/status.mjs`**（Obsidian では `STATUS.md`）で見る。
develop の画面と本番の Worker・D1 はすでに実際に使っている（[D-069](quality-foundation/decisions/D-069.md)）。
当面は機能の不足と実使用の不具合の修正を、正式公開の gate より優先します（[D-027](quality-foundation/decisions/D-027.md)）。
Google Play、14日無料体験、Stripe契約は後続マイルストーンです。

各文書の先頭に `summary`・`status`、現行の文書には `covers`（説明しているコード）と `reviewed`（照合した日）がある。
`covers` のコードが `reviewed` より新しいと `status.mjs` の「古い候補」に出る。

## 情報の優先順位

矛盾した場合は次の順で判断します。

1. 現在のコード、migration、test、実行結果
2. ユーザーが明示した最新判断
3. [判断記録](quality-foundation/decisions.md)の採用事項
4. 現行仕様・契約・runbook
5. 日付付きの文書、作業記録

## 現在の正本

| 知りたいこと | 正本 | 役割 |
|---|---|---|
| 現在の公開可否 | [Web公開準備](quality-foundation/web-release-readiness.md) | Web Free版のrelease gate |
| タスクの状態・優先度・担当 | [タスクボード](quality-foundation/task-list.md) | **状態の唯一の正本** |
| 採用・変更・廃止した判断 | [判断記録](quality-foundation/decisions.md) | 一覧。本文は `decisions/D-0xx.md`（1件1ファイル） |
| agentへの指示・読む順番 | [AGENTS.md](../AGENTS.md) | 全agent共通の指示の正本。`CLAUDE.md`は差分だけ（D-029） |
| 作業規則 | [共同作業ルール](quality-foundation/working-agreement.md) | 競合回避、検証、引き継ぎ |
| 製品全体の現在地 | [プロジェクト現況](project-status.md) | 現行の短いproduct overview |
| 法務原文 | [利用規約](legal/terms.md) / [privacy](legal/privacy-policy.md) | 公開HTMLへ同期する原文 |
| 削除API契約 | [account deletion contract](quality-foundation/account-deletion-contract.md) | App / Worker / D1 / DO境界 |
| デプロイ方式 | [CI/CD](ci-cd.md) | workflow 10本・関門・画面と Worker の版合わせ |
| 品質の測定の基準 | [品質の測定](health-assessment.md) | 決まり。項目・配点・ゲートの正本は `quality/rubric.json`（D-072） |

コード・migrationと現行仕様書が矛盾する場合は、D-028により現在のApp / Worker / migrationを正として
文書を合わせます。選択によって製品の挙動が変わる不明点だけUserへ確認します。

## 使いやすさの監査

[UX-001 の入口](ux/README.md)・[評価基準](ux/criteria.md)・[監査表](ux/audit-matrix.md)・[ホームの次期設計](ux/screens/UX-01-home.md)

## 現行仕様・設計

| 文書 | 現在の扱い |
|---|---|
| [spec.md](spec.md) | 全体構成・D1 の表・DO の状態・デプロイの流れ |
| [api-design.md](api-design.md) | 経路と認可（Worker の経路と照合済み） |
| [sync-spec.md](sync-spec.md) | 同期のやりとり・マージ・join 認可・known gap |
| [non-functional.md](non-functional.md) | 非機能要件（信頼性・可用性・復旧・性能・保持・監視・互換）。現状は事実、目標は User 判断待ちの案 |
| [security-review.md](security-review.md) | 現行security baselineとWeb公開前gap |
| [data-model-design.md](data-model-design.md) | 将来のデータモデル（4層・帳票・10,000店）。User確認待ちのたたき台 |
| [lessons.md](lessons.md) | 事故・ハマりどころと、そこから得た決まり（1件1行） |
| [ai-usage.md](ai-usage.md) | AI の使い方（いまの形・伸ばせるところ・頼み方の型）。User 向け |
| [feature-checklist.md](feature-checklist.md) | 新機能・仕様変更の共通DoD |
| [standards/code-structure.md](standards/code-structure.md) | コードの形の決まり（ルートと入口は組み立てだけ・関数の大きさ・通ったところのリファクタリング。D-073） |
| [standards/testing.md](standards/testing.md) | テストの基準。本番の関門は芯のテストと画面の最小確認だけ（D-069） |
| [standards/cloudflare.md](standards/cloudflare.md) | Cloudflare の基準（Workers・Durable Objects・D1）。公式のベストプラクティスから選んだ決まりと、今の照合結果 |
| [test-cases.md](test-cases.md) | 実機・複数端末の手動回帰（同期・競合・オフライン・破棄復元・共有・写真） |

## 現在の運用・公開資料

- [Web公開準備](quality-foundation/web-release-readiness.md) — 現在のrelease gate
- [品質スコアカード](quality-foundation/quality-scorecard.md) — W1 Web Free版の release 判定を2者が独立採点する表（Play へ進むときは別に見直す）
- [D1復元runbook](quality-foundation/d1-recovery-runbook.md) — draft。前提未整備のため本番実行不可
- [Pro Review runbook](quality-foundation/pro-review-runbook.md) — Access保護された分離review環境
- [PostHog checklist](quality-foundation/posthog-setup-checklist.md) — 分析を有効化するreleaseだけで使用
- [Data flow監査](quality-foundation/data-safety-audit.md) — Web privacyと将来のPlay申告の根拠
- [cf 1.0 の調査](research/cloudflare-cli-1.0.md) — 2026-12-09。Wrangler と併用し、設定の移行は保留にした根拠（CF-002〜004）
- [開発基準の過不足の監査](quality-foundation/standards-gap-2026-12-06.md) — 2026-12-06 の記録（STD-001）
- [アプリの機能・商業評価](research/app-evaluation-2026-09.md) — 2026-09-05（EVAL-001 の結論）。その時点の記録

## 後続マイルストーン

提供順は [D-021](quality-foundation/decisions/D-021.md)
を正とします。

1. **W1（現在）**: Web Free版。trial、Stripe、課金、Play配布なし
2. **A1（将来のAndroid / Google Play milestone）**: Android app内の新規登録を起点に
   14日Pro無料体験、終了後はFree。Webで明示的にStripe契約すると、同じaccountの
   Android appへPro権利を反映

Web登録者にもtrialを付与するか、Stripe/backendをPlayより先に単独公開するかは未決です。

Play専用資料は削除せず、A1着手時に公式要件を再確認して使用します。

- [Google Play readiness](quality-foundation/google-play-readiness.md)
- [Play reviewer guide](quality-foundation/play-reviewer-guide.md)
- [Data Safety回答draft](quality-foundation/data-safety-form-draft.md)

長期・将来設計は [strategy-10yr.md](strategy-10yr.md)、
[roadmap.md](roadmap.md)、[enterprise-design.md](enterprise-design.md)、
[pricing-strategy.md](pricing-strategy.md)、機能の設計は [ordering-analytics-design.md](ordering-analytics-design.md)（発注アシスト・分析）と
[order-history-import-design.md](order-history-import-design.md)（過去の納品履歴の取込）、AI の入口は [mcp-server.md](mcp-server.md)（接続の確かめの一覧は [mcp-connect-checklist.md](mcp-connect-checklist.md)、業務管理の画面と道具の対応は [task-mcp-map.md](task-mcp-map.md)）を参照します。提案は
[proposals.md](proposals.md)に記録し、採用前の仕様として扱いません。

## 履歴

古い監査・snapshot・作業記録・`docs/export/`・月別archive は 2026-12-06 に消した。読むときは git の履歴で
（例: `git log --diff-filter=D --name-only -- docs/`）。作業の記録は`quality-foundation/sessions/`に1件1ファイル（D-033）。
TypeScript 移行（TS-001・2026-12-14 完了）の計画と提案は記録として残す: [ts-migration-plan.md](ts-migration-plan.md)・[ts-migration-plan-review.md](ts-migration-plan-review.md)・[作業記録](quality-foundation/tasks/TS-001.md)。

## 整理ルール

- 物理移動やrenameは、参照linkを一括検証できる独立タスクで行う。
- task状態を詳細fileやsession logへ複製しない。状態は`task-list.md`だけに置く。
- test実績には日付、対象commit、commandを残す。固定件数を恒久仕様にしない。
- legal、API、DB、認可、動作、運用を変えたreleaseでは関連する現行文書も同時更新する。
- 役目を終えた文書は残さず消す（git の履歴で読める）。現行文書からのリンクも同じcommitで外す。
