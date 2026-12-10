---
summary: 製品の現在地の短い overview（何ができて、どこで使われ、次に何を待っているか）。状態の正本ではない
status: 現行
reviewed: 2026-12-10
---

# プロジェクト現況

照合: 2026-12-10 / `develop@82085e81`（App 0.284.22・migration 0053）。

タスクの状態は `node scripts/status.mjs`（Obsidian では `STATUS.md`）と [task-list](quality-foundation/task-list.md)、
docs の地図は [docs/README.md](README.md)、作業ルールは [`AGENTS.md`](../AGENTS.md) が正本。ここには複製しない。

## 何か

**pantops — 在庫とやることを、ひとつに。**（D-035・D-043）
現場の仕事を、みんなで同時に進めて、誰が・いつ・何をしたかが残るスマホWebアプリ（PWA）。起点は飲食店、ただし飲食に縛らない。

## いまどこで使われているか

- **develop の画面（`develop.inventory-app-c40.pages.dev`）と本番の Worker・D1 を本番として使っている**（D-069）。
  develop への push はそのまま利用者に届く。Worker・D1 は User が `Production Backend` のボタンで出す（2026-12-08 に 0053 まで）
- 新規登録は止めている（D-056）。正式公開（Web Free版）の gate は後回し（D-027）→ [Web公開準備](quality-foundation/web-release-readiness.md)
- 当面の優先は、機能の不足と実使用の不具合（D-027）。Stripe・trial・TWA・Google Play 提出は保留

## できること（2026-12 時点）

| 領域 | 主な機能 |
|---|---|
| 棚卸 | 複数端末で同時に数える（Durable Objects + WebSocket）・競合の解決・オフライン復帰・破棄の24時間復元・完了の再開・共有URL（3日） |
| 品目 | 音声・テキスト・バーコード・CSV/Excel/PDF の取込（読み方の保存）・写真（R2）・分類軸と並び替え・非表示の候補・変わらない品目ID |
| 在庫 | 入出庫で動く理論在庫・発注（発注点・補充目標・スケジュール）・在庫金額・前回比・レポート |
| 業務管理 | スタッフの招待と権限・やること（定期・手順・経過）・チェック表・業務日誌・通知（Push） |
| 記録 | 変更の記録（追記だけ）と記録の封（D-054・D-063）・書き出し（Excel/CSV）・使われていない店の削除の決まり（D-061） |
| 土台 | 店舗コード＋PIN／スタッフの暗証番号・トークンの毎日の入れ替え（D-058）・アカウント削除・エラーの記録（D-057） |

細部は各仕様（[spec](spec.md)・[sync-spec](sync-spec.md)・[api-design](api-design.md)）とコードを見る。

## 待っていること（User の判断）

- 非機能要件の6点（可用性・バックアップ・D1 のプラン など → [non-functional](non-functional.md)）
- canonical URL と問い合わせ先（WEB-01・DS-08）。登録を開くときの bot 対策（SEC-005）。警報の通知先（OPS-001）
- 実機での確認待ちのタスク（`status.mjs` の「レビュー待ち」）

## 方向（詳細 → [strategy-10yr](strategy-10yr.md)・[roadmap](roadmap.md)）

- 優先の順: **シンプル（言葉と文字を少なく）**・**在庫とやることのひも付け**・**記録の信頼性（消えない・あとから書き換えられない）**
- 次の大きな柱: HACCP などの衛生記録を複数人でリアルタイムに、改ざんできない記録として残す
- 多店舗（[enterprise-design](enterprise-design.md)）・AI 発注・仕入先連携は、データが貯まってから
- 料金と提供順は [pricing-strategy](pricing-strategy.md)（A1 = Android trial・Web Stripe は保留。D-021）
