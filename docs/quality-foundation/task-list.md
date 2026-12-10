---
summary: タスクの状態・優先度・担当の唯一の正本
status: 索引
---

# 横断改善タスクボード

最終更新: 2026-12-09

**このファイルが状態の正本です。** 状態・優先度・担当を変えるときは、まずここを更新します。
根拠・実装・検証証拠・完了条件は [`tasks/`](tasks/) 配下の各タスクファイルにあります。

- 状態: `未着手` / `進行中` / `レビュー待ち` / `保留` / `完了` / `リスク受容`
- 担当: `未割当` / `Codex` / `Claude Code` / `User`
- P0 は認可・データ境界または**現在のWeb公開**を直接blockする項目

現在は[D-027](decisions.md#d-027--機能の不足と実使用の不具合を品質集中公開gateより優先する)により、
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
| TEST-002 | P1 | 完了 | Claude Code | package分離、E2E の芯（`tests/core/`・画面なし）と画面の最小確認（smoke）を関門で回す形まで（D-069）。残りの候補（権限ごとの操作・発注ルーム・開いたままの自動更新）は詳細fileに残す | [TEST-002.md](tasks/TEST-002.md) |

`DO-001`は重要な既知P1ですが、現時点の監査ではdata破壊を伴わないため、
ownerと回避策を付けてWeb公開後へ送れる候補です。正式なrelease受容はWEB-001で判断します。

## 現状評価

| ID | P | 状態 | 担当 | 対象 | 詳細 |
|---|---:|---|---|---|---|
| EVAL-001 | P2 | 進行中 | Codex | User依頼による現行アプリの機能・商業評価。実装変更なし | [EVAL-001.md](tasks/EVAL-001.md) |
| DOC-004 | P1 | 未着手 | 未割当 | 文書を現行実装へ再同期。第1段（削除契約・spec・API・security）とUser確認2点は済み。残り6つ（api-design・sync-spec・test-cases・README・privacy policy の照合、権限の無い端末の `GET /history`）は詳細fileの「残件」 | [DOC-004.md](tasks/DOC-004.md) |
| DOC-003 | P2 | レビュー待ち | Claude Code | agent向けdocsの整理（AGENTS.md一本化・段階読み・session log当月化・docsリンク検査）。CI組み込みと鮮度台帳の再監査は残件 | [DOC-003.md](tasks/DOC-003.md) |
| STD-001 | P2 | レビュー待ち | User | 開発基準の整備。フェーズ0（現状確認・過不足の洗い出し）済み。テストの基準は採用・実装済み（D-069: 関門を芯のテスト＋画面の最小確認に絞る・画面とWorkerの経路の突き合わせ・develop ＝ 本番）。AGENTS.md にも反映済み。ピンチ拡大の方針・standards の残りの章は User 判断待ち | [standards-gap-2026-12-06.md](standards-gap-2026-12-06.md) |
| DOC-006 | P1 | 進行中 | Claude Code | 文書を AI が読み直さずに済む形へ・鮮度を仕組みで見る。①`scripts/status.mjs`（状況の1枚・Obsidian に STATUS.md）②先頭プロパティ（summary・status・covers・reviewed）と古い候補の CI 警告 は済み。③判断を1件1ファイル ④task-list の整理 ⑤`lessons.md` ⑥古い候補の文書を順に見直す が残り | [README.md](../README.md) |
| NFR-001 | P2 | レビュー待ち | User | 非機能要件の文書（`docs/non-functional.md`）。現状は実装から書いた。目標の数値など6点は User 判断待ち（文書末尾の一覧） | [non-functional.md](../non-functional.md) |
| DOC-005 | P2 | 完了 | Claude Code | docs を Obsidian で読む（develop の docs → R2 の docs 専用バケット → Remotely Save）。PC・スマホで追加・更新・削除が届くのを確認（2026-12-08） | [ci-cd.md](../ci-cd.md#docs-を-obsidian-へdocs-to-obsidian) |
| CF-001 | P2 | 未着手 | 未割当 | Cloudflare の基準（docs/standards/cloudflare.md）とのずれ。小4件（close の返し・秘密の比較・ID・source map）は 0.284.6 で直した（本番 Worker の更新待ち）。残り中4件: 本文の上限・休止で消える依頼・互換日 2025-01-01・索引の確認 | [CF-001.md](tasks/CF-001.md) |
| CF-002 | P1 | レビュー待ち | User | Wrangler 3 → 4（v3 の保守は 2027年Q1 まで）・wrangler-action v4・Pages の Wrangler の版を固定。E2E の補助を新しい Miniflare に合わせた。関門・E2E 全部・dry-run 済み。本番 Worker を Wrangler 4 で出すのは User のボタン | [CF-002.md](tasks/CF-002.md) |
| CF-003 | P2 | 完了 | Claude Code | cf（Cloudflare CLI）は調べるときだけ（`npx -y cf@1 docs search`・`cli search`。依存・CI には入れない）。決まりは standards/cloudflare.md の「道具」、AGENTS.md | [cf 1.0 の調査](../research/cloudflare-cli-1.0.md) |
| CF-004 | P2 | 保留 | 未割当 | cf への設定の移行（`cf migrate`）。条件がそろったら作業 branch で `--dry-run` から再評価: Wrangler の最後のメジャー版・cf が Pages に対応（または Pages をやめる判断）・DO の更新の issue #903 | [cf 1.0 の調査 §8](../research/cloudflare-cli-1.0.md) |
| OPS-002 | P2 | 完了 | Claude Code | 提供元の変化を見張る。週1の Upstream watch が npm・Node.js・Actions・Cloudflare changelog・互換日・期限を見て、label `upstream-watch` の issue に新しいものだけを知らせる | [OPS-002.md](tasks/OPS-002.md) |
| DEP-001 | P2 | 未着手 | 未割当 | 見張りの初回で見つかった依存の更新。`lucide-vue-next` の非推奨（→ `@lucide/vue`）、vite 5→8 など app のメジャー6件、web-push 3→4、手元の Node 22（2027-04-30 で保守終了）、GitHub Actions のメジャー5件（checkout 6→7・setup-node 6→7・cache 4→6・upload-artifact 4→7・download-artifact 4→8）。内容は issue #10 | [OPS-002.md](tasks/OPS-002.md#初回で見つかったこと2026-12-09) |
| TEST-003 | P2 | 完了 | Claude Code | 関門の外の画面のテストの落ちを片付けた。back-button:60 はアプリの不具合（再読み込みでスタッフ画面に戻らない。isAdmin の import 漏れ）を直した。JournalPage（UTC の日付）と tokenRotation（時刻の決め方）のテストを直した。App.* は再現せず据え置き | [TEST-003.md](tasks/TEST-003.md) |
| REPO-002 | P2 | レビュー待ち | User | 615a671・0dc97d3をcommit、追加リモート41bc55dも統合。振り分け74 tests・build成功。User依頼により通常pushする | [REPO-002.md](tasks/REPO-002.md) |

## 次のマイルストーン

| ID | P | 状態 | 担当 | 対象 | 詳細 |
|---|---:|---|---|---|---|
| PLAY-004 | P1 | 保留 | Claude Code | TWA、reviewer、store listing、screenshots | [PLAY-004.md](tasks/PLAY-004.md) |
| DO-001 | P1 | 未着手 | Codex | 公開後の同期UX改善候補 | [DO-001.md](tasks/DO-001.md) |
| ITEM-001 | P1 | 進行中 | Claude Code | 品目に変わらない ID を持たせる（名前の変更・統合・テナントの配布の前提）。I-1〜I-3 実装済み（v0.222.0・migration 0038）。E2E 追加済み。I-1〜I-5 済み（v0.226.0・名前の変更と統合）。残り I-6（主キーを ID へ・公開の移行と合わせる） | [ITEM-001.md](tasks/ITEM-001.md) |
| UI-001 | P2 | レビュー待ち | Claude Code | デスクトップ表示（>=1024px サイドナビ + 本文カラム） | [UI-001.md](tasks/UI-001.md) |
| UI-004 | P2 | 完了 | User | 取り下げ（User 2026-12-05: Rive の試作場 `app/dev/rive/`・`@rive-app/webgl2` を削除。アプリ本体からは使っていなかった） | UI-004.md |
| UI-003 | P2 | レビュー待ち | User | 実装・自動test・build済み。375px実機でU-1〜U-13（循環・慣性・複数段ドラッグ・畳んだ状態の件数押下・面積2段・0件の案内）を目視待ち | [UI-003.md](tasks/UI-003.md) |
| DM-001 | P2 | レビュー待ち | User | データ管理・振り分け・発注基準の改良（v0.105.0〜v0.113.0）。自動test・build済み、画面は一時ページのみ確認。実機・複数端末（Worker再デプロイ後）の確認待ち | [DM-001.md](tasks/DM-001.md) |
| PROD-001 | P1 | レビュー待ち | User | 実装済み（v0.218.0）。要補充＝理論在庫・棚卸の結果に帳簿との差・レポートは数えた数。実機確認待ち | [PROD-001.md](tasks/PROD-001.md) |
| UI-006 | P2 | 完了 | Claude Code | 言葉と概念を減らす。画面の文字を少なく（D-035） | UI-006.md |
| UI-007 | P2 | 未着手 | 未割当 | 業務管理の初回の誘導・案内・説明（D-035） | [UI-007.md](tasks/UI-007.md) |
| CAP-001 | P1 | 完了 | Claude Code | 設定の塊の大きさ。段1（上限・知らせる・取込を止める・毎時の全件読みの索引 0045）と段2（品目ごとの行 0046・`CONFIG_SPLIT`・D-059）を実装。本番は migration 0045・0046 と Worker を dual で反映 → 様子を見て on（User） | [CAP-001.md](tasks/CAP-001.md) |
| RET-001 | P2 | 保留 | Claude Code | 保存期間（D-061: 業務データは使っている限り残す。消すのは2年使われず有料の契約も無い店だけ）。復元（書き出し・この変更を戻す）とポリシー（2027-02-01 適用）は済み。残りは「最後に使った日」と使われていない店の削除（最初の対象は2029-02-01・急がない） | [RET-001.md](tasks/RET-001.md) |
| REC-001 | P1 | 完了 | Claude Code | 記録の封（D-063）。段1（毎時の封・端末で裏で確かめる・書き出しの指紋）、段2（完了＋指紋・再開・入出庫・チェック表の✓を記録帳へ）、段3（発注を消したこと・棚卸結果などの Excel に封シート）。本番は migration 0047・0048 → Worker（User） | [REC-001.md](tasks/REC-001.md) |
| OBS-001 | P1 | 完了 | Claude Code | エラーを自前の Worker に集める（画面・サーバー。伏せて1日1行・30日・`scripts/errors.sh` で読む。本番は migration 0043 と Worker の反映待ち）（D-057） | [OBS-001.md](tasks/OBS-001.md) |
| CLOCK-001 | P1 | 完了 | Claude Code | 時計をサーバーに合わせる（応答の X-Server-Time で端末のずれを直す・未来の時刻を丸める・チェック表の版・在庫の控えの版。本番は Worker の反映待ち）（D-055） | [CLOCK-001.md](tasks/CLOCK-001.md) |
| AUDIT-001 | P1 | 完了 | Claude Code | 変更の記録（業務・品目と設定・チェック表・スタッフを、誰が・いつ・前→後で追記だけの表に。本番は migration 0042 と Worker の反映待ち）（D-054） | [AUDIT-001.md](tasks/AUDIT-001.md) |
| SYNC-001 | P1 | 完了 | Claude Code | 店で同時に触るものの上書きを防ぐ（SYNC-1: 業務✅・設定✅）、店に1本の常時接続（SYNC-2: 業務・チェック表・ルーム一覧・在席・在庫の数・発注・申し送り✅）（D-053）。本番は migration 0041 と Worker の反映（User） | [SYNC-001.md](tasks/SYNC-001.md) |
| REC-002 | P1 | 完了 | Claude Code | 棚卸の操作ログをルーム（RoomDO）が自分で D1 へ書く（端末が送る前に失われても残る）・中身の書き換えをトリガーで止める・記録 id を重ならない形に。本番は Worker（User）、migration 0051 は前後どちらでもよい | [REC-002.md](tasks/REC-002.md) |
| SYNC-005 | P1 | 完了 | Claude Code | オフラインから戻ったときの判定を時計でなくルームの版（rev）で。切れた時刻も serverNow に揃え、時計が進んだ端末のオフライン入力が消えるのを直す | [SYNC-005.md](tasks/SYNC-005.md) |
| REC-003 | P1 | 完了 | Claude Code | 完了した棚卸の操作ログを消さない（取込の上書きでも残す・migration 0052 のトリガー）。取込の上書きと取り消しを記録帳へ | [REC-003.md](tasks/REC-003.md) |
| REC-004 | P1 | 完了 | Claude Code | 完了した棚卸の操作ログの指紋を毎時、記録帳（action 'seal'）へ足して封の鎖に入れる。管理者の端末で計算し直す | [REC-004.md](tasks/REC-004.md) |
| REC-005 | P1 | 完了 | Claude Code | 記録の封の抜き取り検査（管理者の端末が開くたびに古い封を2つ無作為に選び、つながりと中身・操作ログの指紋を計算し直す） | [REC-005.md](tasks/REC-005.md) |

`UI-001`はUser指示で**実装済み**ですが、`WEB-01`〜`WEB-10`のどのgateにも含まれません。
gateへ追加するか公開後へ送るかはUser判断待ちです（D-030）。
モバイル表示は非改変のため、release gate側の375px検証をやり直す必要はありません。
実ブラウザでの目視確認は未実施です。

14日trial/StripeはD-021のA1将来フローとして保持します。W1完了前に実装タスクを開始しません。
Web登録へのtrial適用とStripe/backendの単独公開順はUser判断待ちです。

## 完了

2026-07完了分の詳細は `tasks/completed-2026-07.md`。
2026-08完了分は `CI-001.md`、`DEP-001.md`、
`DOC-001.md`、`DATA-001.md`、
[`DATA-002.md`](tasks/DATA-002.md)、`IMPORT-001.md`。
各詳細内の「未実施」は完了記録時点の状態です。
2026-07完了分は`develop@96233d4`まで、CI-001は`develop@7d47cb4`で初回完了し、
2026-08-04基準の`develop@bc9fb85`ではpreview CI成功済みです（現在HEADのproduction証拠ではありません）。
DEP-001、PLAY-002/003/004の当時の成果は`develop@bc9fb85`までにcommit / push済みです。
Pro Reviewは2026-08-23にD1 `0016`、専用Worker、Pages `develop@4add746`（App 0.68.0）まで更新済みです。
本番Pages / Workerの現行化と本番D1 migrationは未実施です。

| ID | P | 完了日 | 担当 | 概要 |
|---|---:|---|---|---|
| SEC-001 | P0 | 2026-07-25 | Codex | WebSocket の参加完了前メッセージを遮断 |
| SEC-002 | P0 | 2026-07-25 | Codex | 注文 upsert の店舗境界を保証 |
| PLAY-001 | P0 | 2026-07-25 | Codex | account削除backendと関連data削除 |
| SEC-003 | P1 | 2026-07-25 | Codex | Push 購読 API の認証・検証を追加 |
| BUG-001 | P1 | 2026-07-25 | Codex | cron の存在しない列参照を修正 |
| SEC-004 | P1 | 2026-07-26 | Codex | ホスト認可境界を fail-closed 化 |
| TEST-001 | P1 | 2026-07-26 | Codex | 仕入先順の仕様を決め App テストを復旧 |
| DOC-000 | P2 | 2026-07-25 | Codex | 共有監査・引き継ぎ基盤を作成 |
| REPO-001 | P3 | 2026-07-25 | Codex | ローカル生成物を `.gitignore` に追加 |
| CI-001 | P1 | 2026-08-02 | Codex | `develop` のtest/buildとPages preview自動実行 |
| DEP-001 | P1 | 2026-08-02 | Codex | 本番依存の high 脆弱性を解消または隔離 |
| DOC-001 | P1 | 2026-08-06 | Codex | docsの正本・現行・将来・履歴をWeb先行へ整理 |
| DOC-002 | P1 | 2026-10-01 | Codex | 現行実装へ文書を再同期し、2026-08以前のsession/proposal logを月別archive化 |
| DATA-001 | P1 | 2026-08-19 | Codex | 複数writeの原子性、完了ライフサイクル、同期キュー競合を修正（2026-12-03 Claude Code: 業務・設定・チェック表・スタッフの操作・参加申請・新規登録と変更の記録も1つの batch に・v0.252.1） |
| DATA-002 | P1 | 2026-08-19 | Claude Code | sessionId履歴identity、完了・取込の原子性と再送契約を整合 |
| IMPORT-001 | P1 | 2026-08-19 | Claude Code | 品目・過去棚卸取込を非破壊preview、厳格解析、取消可能な契約へ適合 |

## 保留（P2 / P3）

詳細は [`tasks/backlog.md`](tasks/backlog.md)。スプリント後に優先度を再評価します。

| ID | P | 状態 | 担当 | 概要 |
|---|---:|---|---|---|
| REF-001 | P2 | 保留 | 未割当 | 大型コンポーネントと composable を段階分割 |
| PERF-001 | P2 | 保留 | 未割当 | フロント bundle を分割 |
| SEC-006 | P2 | 完了 | Claude Code | トークンを1日ごとに入れ替え・再利用で一式失効・期限切れ掃除（D-058）。Cookie化は WEB-001 後 | [SEC-006.md](tasks/SEC-006.md) |
| CFG-001 | P2 | 完了 | User | 取り下げ（User 2026-12-06: `.claude/` は repository で追跡しておらず、対象の古い hook/command も残っていない → STD-001） |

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

## 変更履歴

- 2026-08-19: Codexの最終独立レビューで `DATA-001` / `DATA-002` / `IMPORT-001` を承認し、
  3件を `完了` へ移した。`DATA-002` からAppへの引継ぎ7点は `DATA-001` / `IMPORT-001` で
  すべて対応済み。最終確認は `develop@e8f5e16` で App 95 files / 1140 passed、
  Worker 26 files / 545 passed、production build成功、`git diff --check`指摘なし。
  本番D1 migration、実D1・実browser、critical E2E、production smokeはタスク完了から分離し、
  `WEB-04` / `WEB-07` / `WEB-09` / `WEB-10` のrelease gateとして継続する。
- 2026-08-19（レビュー修正4回目）: Codex の残P1 1件を修正し、`レビュー待ち / Claude Code` を維持。
  1024px以上で常時表示される `DesktopNav` の `onDesktopNavigate()` が import中断guard を
  見ておらず、Tab / スクリーンリーダーから背面のサイドナビを実行して
  `MasterManagePage` / `MovementPage` を unmount できた（`importBatchId` と計画を失う）。
  `isBackBlocked()` の確認を追加し、guard中は session / sessions / master / movement の
  いずれへも遷移しない。判定は画面内の戻る・PWA Back と同じ関数を共有する。
  `matchMedia` を desktop 相当へ mock した App test を両ページぶん追加（修正前に2件失敗を確認）。
  あわせて **`currentView` を変える全経路を棚卸し**して `IMPORT-001.md` に表で記録し、
  「focus trap が無いのは a11y だけの残risk」という前回の整理を
  **データ整合性リスクでもある**と訂正した。
  検証: App 95 files / 1140 passed、build成功、Worker 26 files / 545 passed。`worker/**` に差分なし。
- 2026-08-19（レビュー修正3回目）: Codex の残P1 1件を修正し、`レビュー待ち / Claude Code` を維持。
  `MasterManagePage` / `MovementPage` の画面内「‹ 戻る」が `@back` → App の直接 view 切替で
  import中断guardを迂回していた（モーダルに focus trap が無く、キーボードTabで背景の戻るへ到達できる）。
  App へ共通ハンドラ `onPageBack()` を追加して両ページの `@back` を集約し、`isBackBlocked()` が
  true なら view を切り替えない。guard解除後は通常どおり戻れる。両ページ×2件の回帰testを
  `App.importBack.test.js` へ追加（修正前に2件失敗を確認）。
  focus trap / inert 化はa11yの別課題として残risk記録に留めた。
  検証: App 95 files / 1135 passed、build成功、Worker 26 files / 545 passed。`worker/**` に差分なし。
- 2026-08-19（レビュー修正2回目）: Codex の `Changes requested` P1 2件を修正し、`レビュー待ち / Claude Code` を維持。
  (1) PWA / ブラウザBackがモーダルのclose禁止を迂回していた。`App._closeTopLayer()` は
  `master`/`movement` から直接 view を切り替えるため、`requestClose()` を通らず unmount され
  `importBatchId` と計画を失っていた。`appMenuState.js` へ Back guard の登録口を追加し
  （既存の削除モーダルと同じパターン）、`App.vue` の `_closeTopLayer()` 先頭で参照する。
  **`App.vue` を import 1行 + ガード1行だけ変更した**（当初の変更禁止指定に対する例外。
  `_closeTopLayer()` は App にしか無く、この経路はここでしか塞げない。第1・第2セッションは merge 済み）。
  (2) `tokenizeCSV` がセル途中の引用符を引用開始として受理し、閉じたあとの文字も許可していたため
  `foo"bar"baz` が**エラーなしで `foobarbaz`** になっていた（全取込入口で品目名が無通知で変わる）。
  引用符はセル先頭でだけ開始可・閉じたら区切りまで、の厳密な状態機械にし `CSV_ERROR_BAD_QUOTE` を追加。
  引用符前後の空白のみ許容（値は変わらないため）。
  検証: App 95 files / 1131 passed、build成功、Worker 26 files / 545 passed。`worker/**` に差分なし。
- 2026-08-19（レビュー修正）: Codex の `Changes requested` P1 3件を修正し、`レビュー待ち / Claude Code` を維持。
  (1) 取消必須の409（`mustCancel`）でも modal を閉じられないようにした。閉じると
  `useDataImport.closeStocktake()` が計画と `importBatchId` を捨て、履歴に別の取消導線が無いため
  `DELETE /imports/:batchId` を二度と呼べなくなっていた（前回「閉じてよい」とした判断の訂正）。
  (2) `resultCsvParser` / `deliveryImportParser` にヘッダとの列数照合を追加。列がずれた行を
  正常データとして受理していた（納品取込では品目名まで別列へずれる）。
  (3) 過去棚卸取込で、日付空欄の実データ行を無通知で捨てず行エラーとして preview へ出すようにした。
  追加10 testが修正前に失敗することを確認済み。
  検証: App 94 files / 1110 passed、build成功、Worker 26 files / 545 passed。
  `worker/**`・`App.vue`・`useStore.js`・`useDataImport.js`・`api.js` に差分なし。
- 2026-08-19: `IMPORT-001` の branch へ `develop@2060090` を merge し、`レビュー待ち / Claude Code` を維持。
  競合は `session-log.md` / `task-list.md` の2fileだけで、**コード側の競合はゼロ**（両方の記録を残して解決）。
  あわせて `DATA-002` から送られていた**引継ぎ6（`409 legacy_import_unverified` の導線）**へ対応した。
  0015のreplay台帳が返す `legacy_import_unverified` / `import_record_missing` / `import_intent_conflict` は
  サーバー側にデータが残るため、再試行は出さず**取消の導線を必ず残す**（統合前の分類のままだと
  「取り消してください」と言われているのに取消ボタンが消えた。develop単独・branch単独では起きない統合時のみの不具合）。
  検証: App 94 files / 1096 passed、build成功、Worker 26 files / 545 passed。
  `worker/**`・`App.vue`・`useStore.js`・`useDataImport.js`・`api.js` に差分なし。
  **migration 0012〜0016は本番未適用。`migration → Worker → App` の順で出す必要がある。**
  詳細は `IMPORT-001.md`。
- 2026-08-19: DATA-001 の再レビュー残件をCodexが直接修正し、`進行中` →
  `レビュー待ち / Codex`へ戻した。解散開始時点ですでにWebSocketがCONNECTINGだと、
  未open socketを閉じられず旧ルームへ遅延joinする問題を修正。接続試行中socketの追跡、
  接続世代による遅延callback失効、退出/account切替cleanup、旧Promiseによる新room stateの
  巻き戻し防止と回帰testを追加した。`worker/**`・migrationは変更していない。
- 2026-08-17: DATA-001 の App第2セッション（完了ライフサイクル・同期キュー）を実装し、
  `進行中` → `レビュー待ち / Claude Code` へ戻した。第1修正セッションが確定した
  **stock/order 別の完了契約**へ App を合わせ、snapshot なしで完了APIを呼ぶ経路を無くした
  （発注は `{ itemCount }` だけを送る）。完了中・結果不明中に `active` を書き戻さない
  busy/unknown状態、完了要求の同一body再送（409 `completion_intent_conflict` 対策）、
  保存レーンの直列化、generationの作成時capture、snapshot ackの版一致、
  再ログインの drain→pull 順序、App mount testの5秒timeout要因の除去を含む。
  `DATA-002` の「Appへの引継ぎ7点」のうち **6（`409 legacy_import_unverified` の導線）は未対応**で、
  過去棚卸取込UIを扱う `IMPORT-001` へ送る。`worker/**`・migrationは変更していない
  （0012〜0016は引き続き未適用で、**migration → Worker → App の順**で出す必要がある）。
  `DATA-002` / `IMPORT-001` / `WEB-001` / `SEC-005` / `WEB-07` の状態・担当は変更していない。
- 2026-08-17（追加3）: 独立レビュー指摘を修正（状態は`レビュー待ち / Claude Code`のまま）。
  過去棚卸replaceの削除を3文→**5文**にし、旧`session_completions`・旧`import_batch_requests`まで
  同一transactionで消すようにした（孤児claim・stale台帳が通常操作で発生していた）。
  取消の対象取得SELECTを削除と同じ`db.batch`の先頭へ移し、`removed`/`sessionIds`が
  実際に消した対象と一致するようにした（事前SELECTの失敗も`cancel_failed`に含む）。
  migration 0015のコメントを`legacy_import_unverified`の現行契約へ修正（SQLは不変）。
  実測: 取込500行+replace50件=40 queries/99 binds、取消=6/3。`app/src`は差分ゼロ。
- 2026-08-17（追加2）: 再レビューHIGH 2件を修正。完了fingerprintの対象を**canonical snapshot全体**へ広げ
  （`code`/`category`/`auditLog` などを変えた再送が replay 成功し、server旧内容・端末新内容になる食い違いを解消。
  除外は `savedAt` / `activeMs` の2つだけ）、台帳を持たない既存取込を
  409 `legacy_import_unverified` で fail-closed にした（復旧は `DELETE /imports/:batchId` → 再取込）。
  切替境界の文書矛盾（必須 vs 許容）を解消し、現行docsの最終照合を 0016 まで へ同期、
  新しい409/400のHTTP伝播testを追加。`app/src`は差分ゼロ。
- 2026-08-17: DATA-002 の再レビュー指摘を修正し、`レビュー待ち / Claude Code` を維持。
  汎用PUTからの完了迂回を409 `use_complete_endpoint`で塞ぎ、棚卸日を`takenAt`ひとつに統一
  （不一致は400 `snapshot_date_mismatch`）、完了確定をserver生成fingerprintのclaimで一意化
  （**migration 0016 追加・未適用**／内容の違う再送は409 `completion_intent_conflict`）、
  過去取込の所有権guardから時刻markerを廃止して同じclaim方式へ統一、
  stale ledger/claimでの偽の成功をfail-closedにし、session/history/batch/account削除と整合させた。
  `MAX_REPLACE_SESSIONS`はguard再設計により40→**50へ復帰**。
  migration切替境界（preflight件数・maintenance条件）を`web-release-readiness.md`へ明文化し、
  現行docsのmigration記載を0010〜0016へそろえた。`app/src`は差分ゼロ。
  **App側5点の追随が必要**（詳細は [`DATA-002.md`](tasks/DATA-002.md)）。
  `DATA-001` / `IMPORT-001` / `WEB-001` / `WEB-07` の状態・担当は変更していない。
- 2026-08-16: DATA-002 の第1修正セッション（Worker / D1 / API整合性）を実装し、
  `レビュー待ち / Claude Code` へ戻した。stock/orderで完了契約を分離（orderは`store_history`を書かず
  正本は`orders`/`order_lines`）、stock snapshotをserver側でcanonical化、completed→activeの巻き戻しを409で禁止、
  過去棚卸replaceを要求台帳（**migration 0015 追加・未適用**）で応答喪失から復帰可能にし、
  replace権限を文中の原子guardへ移した。`POST /sessions`の不正typeがHTTP 400で返るようにし、
  revision応答を書込みと同じ`db.batch`で確定させた。migration 0014 / 0015 をリリース手順へ反映。
  `app/src`は差分ゼロ。**App側3経路（`session_ended`・完了済みからのホーム遷移・order完了）の追随が必要**で、
  必要な payload は [`DATA-002.md`](tasks/DATA-002.md) に記録した。
  `DATA-001` / `IMPORT-001` / `WEB-001` / `SEC-005` の状態・担当は変更していない。
- 2026-08-16: CC第3修正セッション（`develop@e095282` 起点）で `IMPORT-001` の取込データ品質を6点修正し、
  **レビュー待ち / Claude Code** へ戻した。ヘッダ有無の推測を選択値へ反映しない（`商品A` `品目セット` を
  見出し扱いにしない）、結果不明が残るあいだの modal close を3経路とも塞ぐ、HTTP失敗と通信結果不明を
  `status` の有無で分けて永続的4xxを再試行しない、Worker契約と同じ数量・単価上限をclientでも拒否、
  通貨記号を先頭1個だけ許可、閏年を含む実在日検証を両parserで共用。
  `worker/`、`App.vue`、`useStore.js`、`useDataImport.js`、`api.js` は無変更。
  **migration 0012・0013は本番未適用のまま。実D1・実browserは未確認。**
  ブラウザー更新・強制終了をまたぐ `importBatchId` の永続化は対象外で残riskに記録した。
  Codex承認前に `完了`・`WEB-07` 通過・release可としない。詳細は `IMPORT-001.md`。
- 2026-08-10: CCレビュー修正 第1〜第3セッションを実装し、`DATA-001` / `DATA-002` / `IMPORT-001` を
  **レビュー待ち / Claude Code** へ。第1=完了失敗時の状態保持とpending latest-wins、
  第2=sessionId中心の履歴identityと棚卸完了のserver原子性（migration 0012）、
  第3=品目取込のCSV厳格化・alias衝突の非破壊化・preview欠落項目の追加と、
  過去棚卸取込のsessionIdモデル接続（取込前preview・server保存確認・`importBatchId`単位の取消／
  migration 0013）。**migration 0012〜0015はいずれも本番未適用**。実D1と実browserは未確認。
  Codex承認前に`完了`・`WEB-07`通過・release可としない。
  旧 `UI-002` は実体fileを持たず`UI-001.md`へ誤リンクしていたため`UI-001`へ統合し、統合先を記録した。
  詳細は `IMPORT-001.md` / `DATA-001.md` /
  [`DATA-002.md`](tasks/DATA-002.md)、経緯は `session-log.md`。
- 2026-08-09: CC実装のCodex独立reviewで、品目取込のparser・alias衝突・preview・表示文言に
  公開前修正が必要と判定した。WEB-07配下の実装作業を追跡する`IMPORT-001`をP1で追加し、
  3セッションの修正計画を`cc-session-plan.md`へ更新した。既存タスクの状態・担当は変更していない。
- 2026-08-08: User判断で製品実装をClaude Code、release品質基盤と独立reviewをCodexへ分離。
  WEB-001を品質基盤更新として再開し、棚卸中心の公開契約とWeb向け共同採点を追加した。
  production変更、URL/contact、deploy承認待ちは継続する。
- 2026-08-05: `UI-001`（デスクトップ表示）を次のマイルストーンへ追加。User指示で実装済み・PMトリアージ待ち。
  release gate（`WEB-01`〜`WEB-10`）とWeb Free版のscopeは変更していない。
- 2026-08-04: D-021により現在目標をWeb Free版へ変更。WEB-001を新設し、DOC-001だけをCodex進行中へ変更。
  PLAY-004をA1へ保留し、Stripe/trialをA1将来フローへ分離した。
- 2026-08-01: 一覧と詳細を分離。詳細を `tasks/` 配下へ移し、完了分を `tasks/completed-2026-07.md`、
  P2/P3を `tasks/backlog.md` へ。`DATA-002` を P2 → **P1** へ変更し、実使用バグ `R-001` /
  `F-001`〜`F-004` を統合。既存の記録・完了条件・検証証拠は削除していない。
