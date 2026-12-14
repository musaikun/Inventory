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
Stripe、trial、TWA、Google Play提出は引き続き保留します。

## 現在のマイルストーン: Web Free版

| ID | P | 状態 | 担当 | Web公開との関係 | 詳細 |
|---|---:|---|---|---|---|
| WEB-001 | P0 | 保留 | Codex | 公開gateは後回し（D-027）。2026-10-02 から動きなし。判定の正本は web-release-readiness.md（2026-12-10 照合済み）。task file の本文は 2026-10 時点 | [WEB-001.md](tasks/WEB-001.md) |
| PLAY-002 | P0 | レビュー待ち | User | code review済み。canonicalと実機確認待ち | [PLAY-002.md](tasks/PLAY-002.md) |
| PLAY-003 | P1 | 保留 | Codex | canonical/release candidate確定後にWeb最終照合 | [PLAY-003.md](tasks/PLAY-003.md) |
| OPS-001 | P1 | レビュー待ち | User | セキュリティイベントの構造化log・masking・observability設定・privacy文面（保持3日）は済み。残りは警報の通知先だけ（User判断）。互換日は CF-001 へ | [OPS-001.md](tasks/OPS-001.md) |
| PRIV-001 | P1 | 保留 | Codex | release candidateで分析無効・通信なしを検証 | [PRIV-001.md](tasks/PRIV-001.md) |
| SEC-005 | P1 | レビュー待ち | User | 登録のIPレート制限・legacy店舗作成の廃止は実装済み（2026-10-08、User指示で Codex から引き取り）。bot対策の要否はUser判断 | [SEC-005.md](tasks/SEC-005.md) |

`DO-001`は重要な既知P1ですが、現時点の監査ではdata破壊を伴わないため、
ownerと回避策を付けてWeb公開後へ送れる候補です。正式なrelease受容はWEB-001で判断します。

## 現状評価

| ID | P | 状態 | 担当 | 対象 | 詳細 |
|---|---:|---|---|---|---|
| TS-001 | P2 | 進行中 | Claude Code | TypeScript の段階導入と App.vue の分割（D-073）。段階0（検査の .ts 対応・道具の試行・型の検査を関門へ）は済み（最初の .ts は useBusy・BusyOverlay・shared/itemId）。段階A は済んだ: App.vue 4,901 → 473 行（JS のまま）、App のテストは関門から外した。画面の E2E は関門に入れない（§16-10）。新しい `.js`・`lang="ts"` の無い新しい SFC は `check-structure.mjs` が止める（今ある 354 件は `scripts/js-baseline.json`）。段階1（shared）は済んだ（shared に .js 0件。`bugPatterns.mjs` は lint の設定として JS のまま）。段階2（Worker）は済んだ。App 側の段階3（下書き・API の応答・棚卸の画面への受け渡し・App.vue のルート・同期の受け口と DO→端末のメッセージの型）は済んだ（2026-12-14）。Worker 側の段階3（RoomDO の送る所・端末→ルームと店の常時接続の型）と、App 側の送る所・受ける所（useSync・useStoreFeed）も済んだ。次は段階4（残る JS と例外の一覧を User が承認して閉じる）。計画の未決は §16 | [TS-001.md](tasks/TS-001.md) |
| DOC-004 | P2 | 未着手 | 未割当 | 文書の再同期の残り。api-design・sync-spec・test-cases・README は DOC-006 で照合済み、privacy は業務データを追記（2026-12-10）。残り: test-cases にスタッフ・日誌の手動回帰を足すか、権限の無い端末が `GET /history` を呼ばないようにする（App。ログの雑音だけ） | [DOC-004.md](tasks/DOC-004.md) |
| STD-001 | P2 | レビュー待ち | User | 開発基準の整備。フェーズ0（現状確認・過不足の洗い出し）済み。テストの基準は採用・実装済み（D-069: 関門を芯のテスト＋画面の最小確認に絞る・画面とWorkerの経路の突き合わせ・develop ＝ 本番）。AGENTS.md にも反映済み。ピンチ拡大の方針・standards の残りの章は User 判断待ち | [standards-gap-2026-12-06.md](standards-gap-2026-12-06.md) |
| NFR-001 | P2 | レビュー待ち | User | 非機能要件の文書（`docs/non-functional.md`）。現状は実装から書いた。目標の数値など6点は User 判断待ち（文書末尾の一覧） | [non-functional.md](../non-functional.md) |
| CF-001 | P2 | 未着手 | 未割当 | Cloudflare の基準（docs/standards/cloudflare.md）とのずれ。小4件（close の返し・秘密の比較・ID・source map）は 0.284.6 で直し、本番に出た（2026-12-08）。残り中4件: 本文の上限・休止で消える依頼・互換日 2025-01-01・索引の確認 | [CF-001.md](tasks/CF-001.md) |
| HARN-001 | P1 | 進行中 | Claude Code | AIが安全に作り続けるための仕組み（Harness Engineering）。B=コードの形の検査（済）、C=画面を撮る1コマンド（済）、D=掃除の報告（済）、A=本番のエラーを読む口（作った。鍵の設定と本番 apply は User 待ち） | [HARN-001.md](tasks/HARN-001.md) |
| HEALTH-001 | P1 | 進行中 | Claude Code | 品質を続けて測る仕組み（日次の確定点・四半期の5軸・品質ゲート。D-072）。Phase 0（仕様・基準 3.3.1・13領域）済み。Phase 1（日次の採点 `scripts/health/`・`quality-measure.yml`・R2 `health/`）を実装中。手元の1回目 24.1点。各 Phase で User の承認 | [HEALTH-001.md](tasks/HEALTH-001.md) |
| CF-002 | P1 | レビュー待ち | User | Wrangler 3 → 4（v3 の保守は 2027年Q1 まで）・wrangler-action v4・Pages の Wrangler の版を固定。E2E の補助を新しい Miniflare に合わせた。関門・E2E 全部・dry-run 済み。本番 Worker を Wrangler 4 で出すのは User のボタン | [CF-002.md](tasks/CF-002.md) |
| CF-004 | P2 | 保留 | 未割当 | cf への設定の移行（`cf migrate`）。条件がそろったら作業 branch で `--dry-run` から再評価: Wrangler の最後のメジャー版・cf が Pages に対応（または Pages をやめる判断）・DO の更新の issue #903 | [cf 1.0 の調査 §8](../research/cloudflare-cli-1.0.md) |
| DEP-002 | P2 | 未着手 | 未割当 | Worker の依存のメジャー更新: vitest・@vitest/coverage-v8 4→5、web-push 3→4（issue #10）。元の DEP-002（User の手元に staged のまま消えた・中身は不明）を作り直した。小さい更新（wrangler 4.173.1・eslint 10.17.0）は 2026-12-13 に入れた | [issue #10](https://github.com/musaikun/Inventory/issues/10) |
| DEP-001 | P2 | 未着手 | 未割当 | 見張りの初回で見つかった依存の更新。`lucide-vue-next` の非推奨（→ `@lucide/vue`）、vite 5→8 など app のメジャー6件、web-push 3→4、手元の Node 22（2027-04-30 で保守終了）、GitHub Actions のメジャー5件（checkout 6→7・setup-node 6→7・cache 4→6・upload-artifact 4→7・download-artifact 4→8）。内容は issue #10 | [OPS-002.md](tasks/OPS-002.md#初回で見つかったこと2026-12-09) |

## 次のマイルストーン

| ID | P | 状態 | 担当 | 対象 | 詳細 |
|---|---:|---|---|---|---|
| PLAY-004 | P1 | 保留 | Claude Code | TWA、reviewer、store listing、screenshots | [PLAY-004.md](tasks/PLAY-004.md) |
| DO-001 | P1 | 未着手 | Codex | 公開後の同期UX改善候補 | [DO-001.md](tasks/DO-001.md) |
| ITEM-001 | P1 | 保留 | Claude Code | 品目に変わらない ID を持たせる（名前の変更・統合・テナントの配布の前提）。I-1〜I-3 実装済み（v0.222.0・migration 0038）。E2E 追加済み。I-1〜I-5 済み（v0.226.0・名前の変更と統合）。残り I-6（主キーを ID へ・公開の移行と合わせる） | [ITEM-001.md](tasks/ITEM-001.md) |
| UI-001 | P2 | レビュー待ち | User | デスクトップ表示（>=1024px サイドナビ + 本文カラム）。実装済み。gate に入れるかの判断と実ブラウザの目視待ち | [UI-001.md](tasks/UI-001.md) |
| UI-003 | P2 | レビュー待ち | User | 実装・自動test・build済み。375px実機でU-1〜U-13（循環・慣性・複数段ドラッグ・畳んだ状態の件数押下・面積2段・0件の案内）を目視待ち | [UI-003.md](tasks/UI-003.md) |
| DM-001 | P2 | レビュー待ち | User | データ管理・振り分け・発注基準の改良（v0.105.0〜v0.113.0）。自動test・build済み、画面は一時ページのみ確認。実機・複数端末の確認待ち | [DM-001.md](tasks/DM-001.md) |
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

手を付けるときに `tasks/<ID>.md` を作る。

| ID | P | 状態 | 担当 | 概要 |
|---|---:|---|---|---|
| REF-001 | P2 | 保留 | 未割当 | 大型コンポーネントと composable を段階分割（App.vue は TS-001 の段階A へ移した・SessionListPage・InventoryTable・useConfig・useSync・RoomDO）。挙動を変えない小さい差分で |
| PERF-001 | P2 | 保留 | 未割当 | フロント bundle を分割（1 MB 超の chunk 警告。PDF・Excel・分析を遅延 load） |

## 統合済みの課題（新規IDは作らない）

以下は独立したタスクIDを持たず、既存タスクの中で扱います。

| 課題 | 統合先 |
|---|---|
| `postcss` / `xlsx` の production high 脆弱性 | DEP-001 |
| TWAでの価格・購入面（D-021のP1） | [PLAY-004](tasks/PLAY-004.md) |
| plan境界と公開文面の整合（固定Free上限は現在無効） | [WEB-001](tasks/WEB-001.md) |

実使用バグの報告台帳（`bug-reports.md`・2026-07〜08）は 2026-12-10 に消した（全件 DATA-002 へ統合済み。git の履歴で読める）。今は User が会話で報告し、その場でタスクにする。

