---
summary: タスクの状態・優先度・担当の唯一の正本
status: 索引
---

# 横断改善タスクボード

**このファイルが状態の正本です。** 完了したタスクの行は消す（詳細は `tasks/<ID>.md`・セッション記録・git の履歴。DOC-006）。 状態・優先度・担当を変えるときは、まずここを更新します。
根拠・実装・検証証拠・完了条件は [`tasks/`](tasks/) 配下の各タスクファイルにあります。

- 状態: `未着手` / `進行中` / `レビュー待ち` / `保留` / `完了` / `リスク受容`
- 担当: `未割当` / `Codex` / `Claude Code` / `User`
- P0 は認可・データ境界または**現在のWeb公開**を直接blockする項目

現在は[D-027](decisions/D-027.md)により、
実使用で不足している機能と不具合修正を公開gateより優先します。公開gateは廃止せず後回しです。
Stripe、trial、TWA、Google Play提出は引き続き保留し、D-021以前の2週間計画は
履歴として保持します。

## 現在のマイルストーン: Web Free版

| ID | P | 状態 | 担当 | Web公開との関係 | 詳細 |
|---|---:|---|---|---|---|
| WEB-001 | P0 | 進行中 | Codex | 公開契約・独立採点基盤を更新中。production変更はWEB-01のUser判断待ち | [WEB-001.md](tasks/WEB-001.md) |
| PLAY-002 | P0 | レビュー待ち | User | code review済み。canonicalと実機確認待ち | [PLAY-002.md](tasks/PLAY-002.md) |
| PLAY-003 | P1 | 保留 | Codex | canonical/release candidate確定後にWeb最終照合 | [PLAY-003.md](tasks/PLAY-003.md) |
| OPS-001 | P1 | レビュー待ち | Claude Code | セキュリティイベントの構造化log・masking・observability設定は実装済み（2026-10-09、User指示で Codex から引き取り）。警報の通知先・privacy文面はUser判断、互換日更新は未着手 | [OPS-001.md](tasks/OPS-001.md) |
| PRIV-001 | P1 | 保留 | Codex | release candidateで分析無効・通信なしを検証 | [PRIV-001.md](tasks/PRIV-001.md) |
| SEC-005 | P1 | レビュー待ち | Claude Code | 登録のIPレート制限・legacy店舗作成の廃止は実装済み（2026-10-08、User指示で Codex から引き取り）。bot対策の要否はUser判断 | [SEC-005.md](tasks/SEC-005.md) |

`DO-001`は重要な既知P1ですが、現時点の監査ではdata破壊を伴わないため、
ownerと回避策を付けてWeb公開後へ送れる候補です。正式なrelease受容はWEB-001で判断します。

## 現状評価

| ID | P | 状態 | 担当 | 対象 | 詳細 |
|---|---:|---|---|---|---|
| EVAL-001 | P2 | 進行中 | Codex | User依頼による現行アプリの機能・商業評価。実装変更なし | [EVAL-001.md](tasks/EVAL-001.md) |
| DOC-004 | P1 | 未着手 | 未割当 | 文書を現行実装へ再同期。第1段（削除契約・spec・API・security）とUser確認2点は済み。残り6つ（api-design・sync-spec・test-cases・README・privacy policy の照合、権限の無い端末の `GET /history`）は詳細fileの「残件」 | [DOC-004.md](tasks/DOC-004.md) |
| DOC-003 | P2 | レビュー待ち | Claude Code | agent向けdocsの整理（AGENTS.md一本化・段階読み・session log当月化・docsリンク検査）。CI組み込みと鮮度台帳の再監査は残件 | [DOC-003.md](tasks/DOC-003.md) |
| STD-001 | P2 | レビュー待ち | User | 開発基準の整備。フェーズ0（現状確認・過不足の洗い出し）済み。テストの基準は採用・実装済み（D-069: 関門を芯のテスト＋画面の最小確認に絞る・画面とWorkerの経路の突き合わせ・develop ＝ 本番）。AGENTS.md にも反映済み。ピンチ拡大の方針・standards の残りの章は User 判断待ち | [standards-gap-2026-12-06.md](standards-gap-2026-12-06.md) |
| DOC-006 | P1 | 進行中 | Claude Code | 文書を AI が読み直さずに済む形へ・鮮度を仕組みで見る。①`scripts/status.mjs`（状況の1枚・Obsidian に STATUS.md）②先頭プロパティと古い候補の CI 警告 ③判断を1件1ファイル（`decisions/D-0xx.md`）④task-list から完了の行・変更履歴を消す ⑤`lessons.md` は済み。⑥古い候補の文書を順に見直す（sync-spec・security-review・api-design・spec・ci-cd・web-release-readiness・test-cases ほか）が残り | [README.md](../README.md) |
| NFR-001 | P2 | レビュー待ち | User | 非機能要件の文書（`docs/non-functional.md`）。現状は実装から書いた。目標の数値など6点は User 判断待ち（文書末尾の一覧） | [non-functional.md](../non-functional.md) |
| CF-001 | P2 | 未着手 | 未割当 | Cloudflare の基準（docs/standards/cloudflare.md）とのずれ。小4件（close の返し・秘密の比較・ID・source map）は 0.284.6 で直した（本番 Worker の更新待ち）。残り中4件: 本文の上限・休止で消える依頼・互換日 2025-01-01・索引の確認 | [CF-001.md](tasks/CF-001.md) |
| CF-002 | P1 | レビュー待ち | User | Wrangler 3 → 4（v3 の保守は 2027年Q1 まで）・wrangler-action v4・Pages の Wrangler の版を固定。E2E の補助を新しい Miniflare に合わせた。関門・E2E 全部・dry-run 済み。本番 Worker を Wrangler 4 で出すのは User のボタン | [CF-002.md](tasks/CF-002.md) |
| CF-004 | P2 | 保留 | 未割当 | cf への設定の移行（`cf migrate`）。条件がそろったら作業 branch で `--dry-run` から再評価: Wrangler の最後のメジャー版・cf が Pages に対応（または Pages をやめる判断）・DO の更新の issue #903 | [cf 1.0 の調査 §8](../research/cloudflare-cli-1.0.md) |
| DEP-001 | P2 | 未着手 | 未割当 | 見張りの初回で見つかった依存の更新。`lucide-vue-next` の非推奨（→ `@lucide/vue`）、vite 5→8 など app のメジャー6件、web-push 3→4、手元の Node 22（2027-04-30 で保守終了）、GitHub Actions のメジャー5件（checkout 6→7・setup-node 6→7・cache 4→6・upload-artifact 4→7・download-artifact 4→8）。内容は issue #10 | [OPS-002.md](tasks/OPS-002.md#初回で見つかったこと2026-12-09) |
| REPO-002 | P2 | レビュー待ち | User | 615a671・0dc97d3をcommit、追加リモート41bc55dも統合。振り分け74 tests・build成功。User依頼により通常pushする | [REPO-002.md](tasks/REPO-002.md) |

## 次のマイルストーン

| ID | P | 状態 | 担当 | 対象 | 詳細 |
|---|---:|---|---|---|---|
| PLAY-004 | P1 | 保留 | Claude Code | TWA、reviewer、store listing、screenshots | [PLAY-004.md](tasks/PLAY-004.md) |
| DO-001 | P1 | 未着手 | Codex | 公開後の同期UX改善候補 | [DO-001.md](tasks/DO-001.md) |
| ITEM-001 | P1 | 進行中 | Claude Code | 品目に変わらない ID を持たせる（名前の変更・統合・テナントの配布の前提）。I-1〜I-3 実装済み（v0.222.0・migration 0038）。E2E 追加済み。I-1〜I-5 済み（v0.226.0・名前の変更と統合）。残り I-6（主キーを ID へ・公開の移行と合わせる） | [ITEM-001.md](tasks/ITEM-001.md) |
| UI-001 | P2 | レビュー待ち | Claude Code | デスクトップ表示（>=1024px サイドナビ + 本文カラム） | [UI-001.md](tasks/UI-001.md) |
| UI-003 | P2 | レビュー待ち | User | 実装・自動test・build済み。375px実機でU-1〜U-13（循環・慣性・複数段ドラッグ・畳んだ状態の件数押下・面積2段・0件の案内）を目視待ち | [UI-003.md](tasks/UI-003.md) |
| DM-001 | P2 | レビュー待ち | User | データ管理・振り分け・発注基準の改良（v0.105.0〜v0.113.0）。自動test・build済み、画面は一時ページのみ確認。実機・複数端末（Worker再デプロイ後）の確認待ち | [DM-001.md](tasks/DM-001.md) |
| PROD-001 | P1 | レビュー待ち | User | 実装済み（v0.218.0）。要補充＝理論在庫・棚卸の結果に帳簿との差・レポートは数えた数。実機確認待ち | [PROD-001.md](tasks/PROD-001.md) |
| UI-007 | P2 | 未着手 | 未割当 | 業務管理の初回の誘導・案内・説明（D-035） | [UI-007.md](tasks/UI-007.md) |
| RET-001 | P2 | 保留 | Claude Code | 保存期間（D-061: 業務データは使っている限り残す。消すのは2年使われず有料の契約も無い店だけ）。復元（書き出し・この変更を戻す）とポリシー（2027-02-01 適用）は済み。残りは「最後に使った日」と使われていない店の削除（最初の対象は2029-02-01・急がない） | [RET-001.md](tasks/RET-001.md) |

`UI-001`はUser指示で**実装済み**ですが、`WEB-01`〜`WEB-10`のどのgateにも含まれません。
gateへ追加するか公開後へ送るかはUser判断待ちです（D-030）。
モバイル表示は非改変のため、release gate側の375px検証をやり直す必要はありません。
実ブラウザでの目視確認は未実施です。

14日trial/StripeはD-021のA1将来フローとして保持します。W1完了前に実装タスクを開始しません。
Web登録へのtrial適用とStripe/backendの単独公開順はUser判断待ちです。

## 保留（P2 / P3）

詳細は [`tasks/backlog.md`](tasks/backlog.md)。スプリント後に優先度を再評価します。

| ID | P | 状態 | 担当 | 概要 |
|---|---:|---|---|---|
| REF-001 | P2 | 保留 | 未割当 | 大型コンポーネントと composable を段階分割 |
| PERF-001 | P2 | 保留 | 未割当 | フロント bundle を分割 |

## 統合済みの課題（新規IDは作らない）

以下は独立したタスクIDを持たず、既存タスクの中で扱います。

| 課題 | 統合先 |
|---|---|
| CIのNode 20で`node:sqlite`が起動せず、依存packageのengine要件とも不一致 | CI-001 |
| AppのVitestがWorkerテストを重複実行する問題（分離済み。critical E2E等は未完） | [TEST-002](tasks/TEST-002.md) |
| `postcss` / `xlsx` の production high 脆弱性 | DEP-001 |
| TWAでの価格・購入面（D-021のP1） | [PLAY-004](tasks/PLAY-004.md) |
| plan境界と公開文面の整合（固定Free上限は現在無効） | [WEB-001](tasks/WEB-001.md) |
| 履歴の端末依存とデータ源の不整合（`R-001` / `F-001`〜`F-004`） | [DATA-002](tasks/DATA-002.md) |
| ホームを棚卸中心の順路へ戻す画面再編（旧 `UI-002`。実体fileを持たず`UI-001.md`へ誤リンクしていた） | [UI-001](tasks/UI-001.md) |

実使用バグの報告全文・コード根拠・本番D1の調査結果は [`bug-reports.md`](bug-reports.md) に保存しています。

