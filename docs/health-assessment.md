---
summary: 品質を続けて測る仕組み（日次の確定点・四半期の成熟度・品質ゲート）の決まり。項目と配点の正本は quality/rubric.json
status: 規範
covers:
  - quality/rubric.json
  - quality/sources.json
  - quality/accepted-risks.json
  - quality/attestations.json
reviewed: 2026-12-10
---

# 品質の測定（Continuous Engineering Assessment）

単発の監査で終わらせず、**同じ基準で続けて測り、推移と重大なリスクを見る**ための決まり（D-072・HEALTH-001）。

| 正本 | 中身 |
|---|---|
| [`quality/rubric.json`](../quality/rubric.json) | 20領域・125項目・配点・式・ゲート・5軸の目安・ランク。**項目の一覧はここだけに置く**（文書に写さない） |
| [`quality/sources.json`](../quality/sources.json) | 参照する公式の基準の版・URL・確かめた日 |
| [`quality/accepted-risks.json`](../quality/accepted-risks.json) | 受容したリスク（期限つき） |
| [`quality/attestations.json`](../quality/attestations.json) | 人の確認の記録（期限つき） |
| [`quality/rubric-changelog.md`](../quality/rubric-changelog.md) | 基準を変えた理由 |
| R2 `pantops-docs` の `health/`（Phase 1 から） | 結果（毎回の JSON・Markdown・課題の台帳）。Obsidian が直接読む。**git には commit しない** |

## 1. 2つの層

| | 日次の層 | 四半期の層 |
|---|---|---|
| 問い | 今、機械で証明できるのはどこまでか | どのくらい成熟しているか |
| 点 | 項目の合否 × 配点 → **確定点・上限点・確認率・信頼度** | 20領域 × 5軸（方針15・実装25・実効性30・自動化20・保守性10） |
| 作る人 | 機械（AI の項目は前の判定を再利用） | 下書きは Codex、確認は User。実装した agent と別の者が付ける |
| つながり | — | 「自動化」の軸だけは日次の層から機械で計算する |

2つの点は混ぜない。差が大きい領域は「機械の検査が足りない」印として使う。

## 2. 領域と総合

- 20領域は Codex の成熟度監査（2026-12）と同じ（01 要件工学〜20 FinOps）。業界標準との対応は `rubric.json` の `domains[].refs`。
- **総合** = 5グループ（設計・実装25%／ドキュメント・知識管理15%／AI 開発基盤15%／品質保証・セキュリティ25%／開発・運用基盤20%）の重み × グループ内の領域の単純平均。
- 依頼の12のスコア（コード品質・セキュリティ・本番運用準備度など）は、領域の単純平均で作る**見方**（`views`）。総合には足さない。
- **ランク**: S 90以上・A 80以上・B 70以上・C 60以上・D 50以上・E それ未満。

## 3. 日次の層の採点

- 項目の状態は7つ: `pass`・`partial`・`fail`・`not_checked`（未確認・期限切れ）・`error`（検査失敗）・`not_implemented`（未実装）・`n_a`（対象外）。
- **未確認・検査失敗・未実装は0点で分母に残す**。だから確かめていない項目を隠しても点は上がらない。
  表示は常に組で出す: 「総合 36点（上限 81・確認率 55%・信頼度 低）」。
- 対象外は、項目の `na` の条件に証拠つきで当たるときだけ。その場で宣言しない。
- 証拠には期限がある（頻度ごとの `max_age_days`）。期限を過ぎた合格は未確認に戻る。
- 採点は純粋な関数にし、入力の指紋（commit・基準の版と hash・ツールの版・証拠の hash・脆弱性 DB の取得日時）を結果に残す。**同じ指紋なら同じ結果**になることを test で固定する。
- AI の判定は入力の hash ごとに保存し、入力が変わらない限り再利用する。AI の判断を含む項目は配点の約10%までにする。

## 4. 四半期の層（5軸）

- 各軸は目安の5段階（0・25・50・75・100%）だけで付ける。段階の条件は `rubric.json` の `maturity.anchors`。
- 軸ごとに根拠（パス・run ID・日次の結果）を付ける。根拠の無い軸は確認率に入れない。
- 初回の基準点は Codex の監査（2026-12・`d5038d68`・**65.6点・C**）。丸め方が違うので基準の版 `0`（参考）として扱い、比べるときはそう明示する。
  領域ごとの値は [`tasks/HEALTH-001.md`](quality-foundation/tasks/HEALTH-001.md)。

## 5. 品質ゲート

重大なセキュリティ違反とデータ消失のリスクは、点数と別に合否で出す（8つ・`rubric.json` の `gates`）。

- ゲートは点数を変えない。ダッシュボードの一番上に出し、未確認を「合格」と表示しない。
- 1つでも不合格なら、本番運用準備度に「公開保留」と並べて出す。
- **G-CHG-1（本番に出す道）**: 開発の速さを落とさないため、PR・必須チェックは求めない。
  develop の force push と削除の禁止 ＋ 関門を定義するファイル（workflow・`scripts/check-*.mjs`・`e2e/tests/core/`・`structure-baseline.json`）の変更を1日以内に検知して issue、の2つで合格（D-072）。
- 受容は `accepted-risks.json` に理由・判断・**期限**を書く。期限を過ぎると不合格に戻る。

## 6. いつ何を走らせるか

- 本番の画面を出す道（develop-preview）には**数秒で終わる検査だけ**を足す。重いものは定時の `health.yml`（日次・週次・月次）。
- 本番に対しては**読み取りだけ**（ヘッダ・公開 URL・経路の突き合わせ・preflight）。動的検査・負荷・復旧訓練・切り戻し訓練は Pro Review かローカルで行う。
- AI の項目は CI で走らせない。User が「月次（四半期）の評価をして」と頼んだときだけ。CI に AI の API の鍵は置かない。

## 7. 結果の置き場所と公開の範囲

リポジトリは公開なので、出す場所で書く中身を分ける。

| 出力先 | 書いてよいもの |
|---|---|
| R2 `health/`・Obsidian | 全部（セキュリティの詳細を含む） |
| GitHub issue・Actions の job summary | 点数・項目 ID・件数・重大度だけ。セキュリティの項目は場所・文面・パッケージ名を書かない（D-057 と同じ） |
| リポジトリ | 基準・人の確認・受容（security-review.md に書いた範囲の粒度） |

- 既存の docs の同期（`rclone sync`）はバケットの余分を消すので、`health/` を同期から外す（Phase 1 の必須の変更）。
- 課題は指紋（項目・規則・場所・パッケージの major 版）で重複を防ぐ。2回続けて見えなければ解消として閉じ、再発したら開き直す。
- issue は巻物1件（label `health`）＋ゲート不合格と致命・高の新しい課題だけ。着手する作業は task-list へ（issue は通知と話し合いの場で、状態の正本ではない）。
- **AI の自動修正はしない**。直すのは User が頼んだときだけ。

## 8. 基準の変え方

- `rubric.json` を直し、`version` を上げる（MAJOR: 項目の削除・配点や重みの変更／MINOR: 項目の追加／PATCH: 文言）。
- 理由を `rubric-changelog.md` に1行足す。基準を変えた回は、前回の証拠を新しい基準で採点し直した値も残す。
- 公式の基準の版が変わったら `sources.json` を直す。`verified` が `no`・`search` のものは、人が原典を開いて確かめたら `page` にする。

## 9. 進め方

段階（Phase 0〜5）と現在地は [`tasks/HEALTH-001.md`](quality-foundation/tasks/HEALTH-001.md)。各 Phase の終わりに User の承認を取って次へ進む。
