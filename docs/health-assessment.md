---
summary: 品質を続けて測る仕組み（日次の確定点・四半期の成熟度・品質ゲート）の決まり。項目と配点の正本は quality/rubric.json
status: 規範
covers:
  - quality/rubric.json
  - quality/sources.json
  - quality/accepted-risks.json
  - quality/attestations.json
  - quality/e2e-config-allow.json
  - quality/test-skips.json
  - scripts/health/score.mjs
  - scripts/check-ledgers.mjs
  - scripts/health/run.mjs
  - scripts/health/weekly.mjs
  - quality/core-files.json
  - quality/egress-allow.json
  - scripts/health/bundle.mjs
  - quality/data-cases.json
  - quality/authz-cases.json
  - scripts/health/trend.mjs
  - scripts/health/cycles.mjs
  - scripts/health/secretAlerts.mjs
  - quality/sync-cases.json
  - scripts/health/ledgers.mjs
  - scripts/health/legal.mjs
  - quality/legal-compare.json
  - scripts/health/lintWarnings.mjs
  - quality/lint-baseline.json
  - scripts/health/licenses.mjs
  - quality/license-allow.json
  - scripts/health/eol.mjs
  - scripts/health/mustRules.mjs
  - quality/must-rules.json
  - scripts/health/sessions.mjs
  - scripts/health/obsidian.mjs
  - scripts/health/extLinks.mjs
  - scripts/health/delivery.mjs
  - scripts/health/notices.mjs
  - scripts/health/prodErrors.mjs
  - scripts/health/tsRatio.mjs
  - .github/workflows/quality-measure.yml
reviewed: 2027-01-01
---

# 品質の測定（Continuous Engineering Assessment）

単発の監査で終わらせず、**同じ基準で続けて測り、推移と重大なリスクを見る**ための決まり（D-072・HEALTH-001）。

| 正本 | 中身 |
|---|---|
| [`quality/rubric.json`](../quality/rubric.json) | 13領域・115項目（点が付くもの89）・証拠の部分・配点・式・ゲート・5軸の目安・ランク・止める場所・成果物。**項目の一覧はここだけに置く**（文書に写さない） |
| [`quality/sources.json`](../quality/sources.json) | 参照する公式の基準の版・URL・確かめた日 |
| [`quality/accepted-risks.json`](../quality/accepted-risks.json) | 受容したリスク（依存だけ。1つのアドバイザリ × 1つの成果物・期限と緩和のテストつき）。いまは0件（pdfjs-dist の1件は 2026-12-21 に 6 へ上げて外した。採点の試験は見本として中に持つ） |
| [`quality/attestations.json`](../quality/attestations.json) | 人の確認の記録（期限つき） |
| [`quality/rubric-changelog.md`](../quality/rubric-changelog.md) | 基準を変えた理由 |
| R2 `pantops-docs` の `health/`（Phase 1 から） | 結果（毎回の JSON・Markdown・課題の台帳）。Obsidian が直接読む。**git には commit しない** |

## 1. 2つの層

| | 日次の層 | 四半期の層 |
|---|---|---|
| 問い | 今、機械で証明できるのはどこまでか | どのくらい成熟しているか |
| 点 | 項目の合否 × 配点 → **確定点・上限点・確認率・信頼度** | 13領域 × 5軸（方針15・実装25・実効性30・自動化20・保守性10） |
| 作る人 | 機械（AI の項目は前の判定を再利用） | 下書きは Codex、確認は User。実装した agent と別の者が付ける |
| つながり | — | 「自動化」の軸だけは日次の層から機械で計算する |

2つの点は混ぜない。差が大きい領域は「機械の検査が足りない」印として使う。

## 2. 領域と総合

- 領域は日次も四半期も同じ**13**（D01 要件・仕様契約〜D13 費用・運用負担）。Codex の監査の20領域をまとめたもので、旧領域との対応は `domains[].from_v1`、業界標準との対応は `domains[].refs`。
- **総合** = Σ 領域の固定の重み × 領域の点。重みは製品の芯に寄せる（同期・データ完全性14%・認証・認可・製品セキュリティ14%・文書と引き継ぎ10%・AI の作業環境10% …。値は `domains[].weight`）。
  グループ（製品・実装／文書・知識／AI／品質・安全／運用）は表示のためだけ。
- 依頼の12のスコア（コード品質・セキュリティ・本番運用準備度など）は、領域か項目の接頭辞で作る**見方**（`views`）。総合には足さない。
- 基準を変えたら、**1項目が総合に与える最大の影響**（上限4点）と **AI の関わる項目の合計**（上限12点）を計算して changelog に書く（`scoring.limits`）。
  項目の少ない領域の1項目が総合を大きく動かすのを防ぐ。
- **ランク**: S 90以上・A 80以上・B 70以上・C 60以上・D 50以上・E それ未満。

## 3. 日次の層の採点

- 項目の状態は5つ: `pass`・`partial`・`fail`・`unknown`・`n_a`（対象外）。
  - `fail` は検査で不合格、または**対策が無いと確定**したもの。上限点でも0のまま。
  - `unknown` は結果が分からないもの。理由を必ず付ける（`not_implemented` 検査が未実装・`no_access` 権限が無い・`stale` 期限切れや SHA の不一致・`error` 検査が落ちた・`not_run` 走らなかった）。上限点では満点に戻す。
- **unknown は0点で分母に残す**。だから確かめていない項目を隠しても点は上がらない。
  表示は常に組で出す: 「総合 36点（上限 81・確認率 55%・信頼度 低）」。上限点と確認率も総合と同じ重みで集める。確かめた項目が0なら信頼度は「算出不可」。
- 採点の種類（B・T・R・C・info）は数値の欄で定義する（B は合格の条件、T は単位・向き・満点と半分の境界、R は分子・分母・下限・満点の率、C は数え方と1件あたりの減点）。式は `scoring.types`。
- **参考の項目**: `info` は値だけ出し、点・分母・信頼度・ランクに入れない（滞留日数・行数・Scorecard の集計点など、点にすると数字合わせを生むもの）。
  `provisional` は閾値が実測で決まるまで info と同じ扱いにする（カバレッジ80%・死活99%・同期1秒・不安定率など）。外すと点の付く項目が変わるので MAJOR。
- 対象外は、項目の `na` の条件に証拠つきで当たるときだけ。その場で宣言しない。**権限が無い・鍵が無い・収集が古いは対象外ではなく unknown**。
- T の境界は「満点の値ちょうどで満点」。点の付く T は閾値の根拠（`threshold_basis`）を持つ。点から状態へは s=1 で pass・0<s<1 で partial・0 で fail。
- 評価には2つの場面がある: **daily**（develop の HEAD。項目・領域・総合の点とゲート）と **release**（出す候補の SHA と対象の環境。**ゲートと公開の条件だけ**で、点は出さない）。
- 証拠は**部分ごと**に持つ（`evidence_parts`。ID は `項目.名前`。例: SRE-06 は `SRE-06.backup`（日次）と `SRE-06.restore`（半期）を別々に）。
  部分ごとに頻度・鮮度・何を測るか（`subject`）を書き、要る場面（`contexts`）と項目の頻度はそこから導く。
  - `sha`（per_sha）: その場面の SHA のコード → daily と release ／ `head`（periodic）: 取った時の HEAD のコード → daily だけ
  - `repo`（periodic）: リポジトリ全体・GitHub の設定・本番の状態 → daily と release ／ `candidate`（per_env）: 候補と環境の組 → release だけ
  - 例: 依存の audit は、日次は HEAD の `SUPP-01.audit`、公開時は候補の `SUPP-01.candidate` だけを見る（HEAD が先へ進んでも公開時の判定は変わらない）
  - 項目は、その場面で要る部分のうち一番悪い状態になる。その場面で要る部分を持たない項目は「判定しない」と出し、点・分母・上限点・確認率に入れない。
    要る部分があるのに証拠が無ければ unknown で分母に残す。判定する点の付く項目が0の領域は「対象外」で、重みを残りに比例で配る
  - **部分が混ざるとき**（固定テストあり。ゲートの順と同じ考え）:
    B は、ある部分の不合格が確かめられれば、ほかの部分が欠けていても `fail`（0点・確かめた側に数え、上限点も0）。
    違反が無く1つでも欠ければ `unknown`（0点・上限点は満点・確認率に入れない）で、欠けた部分と理由を `missing` に残す。
    T・R・C は全部の部分がそろうまで `unknown`（CICD-01 の①の違反は、点ではなくゲート G-CHG-1 の `fail` で見せる）。
    結果は証拠の並び順によらない
  - `per_sha`: 評価する commit の SHA の証拠だけ（日数の期限は使わない。入力のファイルが変わっていなければ前の証拠を使い回す）
  - `per_env`: 出す候補の SHA と対象の環境（本番 D1 など）の組の証拠だけ（35日以内）
  - `periodic`: 評価の時刻から、その部分の頻度の `max_age_days` 以内
  - 期限を過ぎた合格は `unknown`（`stale`）に戻る
  - 候補が複数あれば、場面の SHA・環境に合わない・as_of より後・期限切れのものを除き、SHA の完全一致 → 新しさ → attempt → 中身の sha256 の小さい方、の順に1つ選ぶ
- 信頼度は証拠の来歴で決める: 検査を直接実行 1.0・設定や API を読んだ 0.9・人 0.9・AI 0.7。
- 採点は純粋な関数にし、入力（**評価の時刻 as_of**・commit・基準の hash・設定・採用した証拠・受容と人の記録の hash・道具の版と脆弱性 DB の取得時刻）を結果に残す。**同じ入力なら同じ結果**になることを test で固定する。
- AI の判定は（モデル・プロンプト・判定の基準・対象の証拠）の hash ごとに保存し、変わらない限り再利用する。
- 内部は小数のまま計算し、表示とランクの判定の直前に小数1桁へ丸める。見方（`views`）は選んだ領域の重みを1にそろえて同じ式で集める。

## 4. 四半期の層（5軸）

- 記録は `docs/quality-foundation/assessments/<YYYY>-Q<n>.md`（先頭に `status: 記録`・`assessed_at`・`assessor`）。docs に置くので Docs to Obsidian が R2（Obsidian）にも写す。AGENT-03 が前回からの日数と次の期限（四半期の終わり）を出す
- 各軸は目安の5段階（0・25・50・75・100%）だけで付ける。段階の条件は `rubric.json` の `maturity.anchors`。
- 軸ごとに根拠（パス・run ID・日次の結果）を付ける。根拠の無い軸は確認率に入れない。
- 「自動化」の軸 = その領域の重要な制御（high 以上の機械の項目）のうち、自動化が**定着**している配点の割合。
  定着 = 直近の予定の回の8割以上で結果が出て、失敗の通知先があり、届いた記録がある。その日の計測の失敗では下げない。
  分母0ならこの軸は対象外（残りの軸で100点にそろえる）。近い段階が2つ同じ距離なら低い方。
- Codex の監査（2026-12・`d5038d68`・**65.6点・C**）は基準の版 `0`（20領域）の値として残す。2.0.0（13領域）とは比べない。
  領域ごとの値は [`tasks/HEALTH-001.md`](quality-foundation/tasks/HEALTH-001.md)。

## 5. 品質ゲート

重大なセキュリティ違反とデータ消失のリスクは、点数と別に合否で出す（8つ・`rubric.json` の `gates`）。

- ゲートは**項目の点から推定しない**。ゲートごとの必須の証拠（`gates[].required`。ID・見る証拠の部分・台帳と区分・場面）で、場面ごとに判定する。
  判定の順は1本（`gate_rule`）:
  1. 受容の外の違反が確かめられた → `fail`（台帳はあるが要るケースが無いと確定したのも違反）
  2. 要る証拠に欠測（無い・古い・走っていない・台帳が未実装）がある → `unknown`
  3. 証拠がそろい、違反が期限内の有効な受容だけ → `accepted_exception`。**受容を許すのは依存のゲート（G-SEC-2）だけ**（`release_exception`）
  4. 違反0 → `pass`
  - 成果物ごとのゲート（G-SEC-2）は成果物ごとに同じ順で決め、全体は fail > unknown > accepted_exception > pass の悪い方（App が受容済みで Worker が欠測なら unknown）
  - その場面で要る証拠が無いゲートは「その場面では判定しない」と出す（G-DATA-3 は release だけ）
  - ゲートは点数を変えない。ダッシュボードの一番上に出し、unknown を「合格」と表示しない
  - **台帳つきの必須**（G-SEC-4 の `quality/authz-cases.json`・G-DATA-2 の `quality/data-cases.json`。区分ごと）: 残ったテストが全部緑でも、要るケースが台帳から抜けていれば合格にしない。
    要るケースの集合（照合先）は台帳の外から数える: 認可の read・write は Worker の全経路（`check-api-contract.mjs` と同じ読み取り）、
    websocket は RoomDO が受けるメッセージの種類、store_boundary は店の ID を受ける経路、revocation は権限の取り消しの種類。
    データの tamper・deletion・finalize は、封・削除・確定を行う経路と関数。台帳は「ケース ID → それを確かめるテスト」の対応で、実行の証拠はケース ID ごとの結果。
    判定: 台帳が無い・照合先を数えられない → `unknown` ／ 照合先のケースが台帳に無い → `fail`（実行の結果によらない）／
    台帳は完全で、要るケースの結果に fail → `fail` ／ 実行の証拠が無い・結果の欠けたケースがある → `unknown` ／ 全部 pass → `pass`。
    台帳と照合先は採点の入力（`ledgers`）として指紋に入る。照合先と台帳の読み取り・実行は `scripts/health/ledgers.mjs`。read・write は経路ごと（台帳の区分に無い経路は write に数える）、websocket は経路と RoomDO の `case` の種類、store_boundary は URL に店の ID を持つ経路（`b:` を付ける）、revocation は `REVOCATIONS`
- 日次は daily の場面、正式公開は release の場面のゲートで見る。その場面の全ゲートが pass（G-SEC-2 は accepted_exception も可）のときだけ、本番運用準備度を「準備済み」と出す（受容があれば「受容あり」と並べる）。それ以外は「公開保留」。
  正式公開には、加えて直近の復旧訓練（SRE-03）とバックアップの証拠（SRE-06）を求める（`views.readiness.release_requires`。release の結果の `readiness.requires` に出す。欠測は合格にしない）。
- G-SEC-2 は成果物（`artifacts`: app-pages・worker）ごとに、同じ audit の結果から生の件数・期限内の受容・受容の外・欠測を分けて出す。
  配る依存の範囲は build の出力に実際に入った module（App は vite の manifest、Worker は bundle の metafile）を、宣言の区分に関係なく lockfile と対応付けて決める。
  対応が取れない module は欠測。範囲の sha256 を証拠に残す。
- **止める場所**（`enforcement`。開発の速さを落とさない）:
  - develop への push は止めない。止めるのは今の関門（Develop Preview）だけ。ゲートの不合格は日次で「公開保留」と issue で知らせる
  - 秘密は GitHub の push protection で push の時に止める（Phase 2 で User が有効にする）
  - Worker の依存・migration・本番 D1 は、本番 Worker の反映前（preflight）で止める。App の依存は今は知らせるだけで、正式公開の判定で止める
- **G-CHG-1（本番に出す道）**: PR・必須チェックは求めない。develop の force push と削除の禁止が効いていること ＋
  関門を定義するファイル（workflow・呼ぶ scripts・package.json の scripts・E2E の設定と core・`structure-baseline.json`・`quality/**`（基準・受容・許可の一覧）・`scripts/health/**`（採点））の変更を**24時間以内に事後検知**して issue、の2つで合格（D-072）。
  証拠は4つ: ルールセット・検知器の最後の成功・実際の変更の時刻と issue の時刻の照合・四半期に1回の試し（手動起動の試しの入力。develop に push しない）。検知器の最後の成功が2日を超えたら unknown と issue にし、検知器のファイルの変更も検知の対象にする。
  検知器と採点を同時に書き換える穴は、守る相手が悪意でなく AI の誤りなので受け入れる（D-072 の追記2）。
  - **基準を緩めて点を上げない**: AI は `quality/`・`scripts/health/` を User の承認なしに緩めない（AGENTS.md）。
    検知器ができるまでの間も、日次の報告の先頭に直近2日の変更の commit を出し、人が中身を見る
- 受容は依存だけ。`accepted-risks.json` に、アドバイザリ・成果物の ID・パッケージ・版の4つで照合できる形で書く（理由・緩和のテストの ID・承認者・UTC の期限）。
  期限を過ぎるか、緩和のテストが**その候補 SHA で**緑でなければ受容は効かない。受容しても元の件数は結果に残す。SAST・秘密・データには受容を使わない。
- **本番の変更失敗率**（CICD-02）= 直近30日の成功した本番の画面への反映のうち、24時間以内に revert・それを直す commit・本番エラーの増加のどれかが結び付いたもの（結び付けの証拠を残す）。
  関門で止まった CI の赤は数えない（CI の失敗率 CICD-11 として参考に出す）。反映から24時間たっていないものは「観測中」で分母から外し、反映が0件なら「反映なし」と出す（0%にしない）。

## 6. いつ何を走らせるか

- 本番の画面を出す道（develop-preview）には**数秒で終わる検査だけ**を足す。今は基準の検査・採点のテスト・テストの skip（QA-09。`check-skips.mjs`）。重いものは定時の `quality-measure.yml`（日次）。
  新しいブラウザの job は時間を実測してから足す。axe・WebKit・Lighthouse は同じ build を使い回し、対象を変えたときか週1。
- 最初（Phase 1）は、今ある検査の結果から採れる15〜20項目だけ作る。残りは unknown（`not_implemented`）のまま点に出る。
- 変わっていない入力の静的な検査は、日付だけで再実行しない（前の証拠を使い回す）。Phase 1 の検査は全部で約20秒なので毎日集め直す。使い回しは重い検査を足すときに作る。
- 本番に対しては**読み取りだけ**（ヘッダ・公開 URL・経路の突き合わせ・preflight）。動的検査・負荷・復旧訓練・切り戻し訓練は Pro Review かローカルで行う。
- AI の項目は CI で走らせない。User が「月次（四半期）の評価をして」と頼んだときだけ。CI に AI の API の鍵は置かない。

## 7. 結果の置き場所と公開の範囲

基準は**リポジトリが公開**であることを前提にしている（`rubric.json` の `assumptions` の A-1。ゲートの道具と Actions の費用がこれに依る）。日次の採点が確かめ、崩れたら一番上に出して issue にする。

リポジトリは公開なので、出す場所で書く中身を分ける。

| 出力先 | 書いてよいもの |
|---|---|
| R2 `health/`・Obsidian | 全部（セキュリティの詳細を含む） |
| GitHub issue・Actions の job summary | 点数・項目 ID・件数・重大度だけ。セキュリティの項目は場所・文面・パッケージ名を書かない（D-057 と同じ） |
| リポジトリ | 基準・人の確認・受容（security-review.md に書いた範囲の粒度） |

- 既存の docs の同期（`rclone sync`）はバケットの余分を消すので、`health/` を同期から外す（Phase 1 の必須の変更）。
- 1回の記録（`runs/<日時>Z-<SHA>.json`）は上書きしない名前で置き、その sha256 を公開の issue に書く。R2 の写しが書き換わっても、issue の値と合わないので分かる。
  R2 の Object Lock（消せない設定）と復元の試しは、記録が判断に使われるようになってから考える（User の Cloudflare の設定が要る）
- 品質の点と測定の成否は分けて出す: 集めようとした部分のうち取れた数・検査の失敗・証拠なし（`collection`）と、未確認の項目の理由ごとの数
- Obsidian に配る報告には token・利用者のデータ・生のログを入れない。要る範囲に正規化した証拠だけ置く。
- 課題は指紋（項目・規則・場所・パッケージの major 版）で重複を防ぐ。**同じ範囲を正常に2回検査して**見えなければ解消として閉じ（検査が落ちた回は数えない）、再発したら開き直す。
- issue は巻物1件（label `health`）＋ゲート不合格と致命・高の新しい課題だけ（label `health-finding`。指紋は項目 ID・ゲート ID）。
  前回の状態は巻物の本文の隠しコメント（点・ゲート・課題の ID）。総合が1点（`DROP_POINTS`）以上下がった・合格のゲートが落ちた・新しい課題が出た回だけ巻物にコメントする（初回は知らせない）。着手する作業は task-list へ（issue は通知と話し合いの場で、状態の正本ではない）。
- **AI の自動修正はしない**。直すのは User が頼んだときだけ。

## 8. 基準の変え方

- `rubric.json` を直し、`version` を上げる（MAJOR: 点の付く項目の集合・配点・重み・式が変わる。provisional を外すのも含む／MINOR: 点の付かない項目の追加／PATCH: 文言）。
  MAJOR の回は、前の証拠を新しい基準で採点し直せる範囲で直し、推移に「基準の変更」の印を付ける。
- 理由を `rubric-changelog.md` に1行足す（1項目の最大の影響と AI の合計も）。基準を変えた回は、前回の証拠を新しい基準で採点し直した値も残す。
- 公式の基準の版が変わったら `sources.json` を直す。`verified` が `no`・`search` のものは、人が原典を開いて確かめたら `page` にする。

## 9. 実装（Phase 1）

| ファイル | 役目 |
|---|---|
| `scripts/health/check-rubric.mjs` | 基準そのものの検査（ID・参照・重み・採点の欄・ゲート・影響の上限）。採点の前に必ず通す |
| `scripts/health/score.mjs` | 採点（純粋な関数。時計・ファイル・ネットワークを読まない） |
| `scripts/health/collect-repo.mjs` | リポジトリの中だけで取れる証拠（既存の検査を走らせる・設定を読む） |
| `scripts/health/collect-github.mjs` | GitHub の API で読む証拠（前提 A-1・ルールセット・関門の run と E2E の記録・失敗率）。`gh api` で読むだけ |
| `scripts/health/collect-audit.mjs` | 配る依存の脆弱性（成果物ごと）と、受容の緩和のテストの実行 |
| `scripts/health/run.mjs` | 集める → 採点 → `latest.json`・`runs/<日時>Z-<SHA>.json`（証拠つき・上書きしない）・`HEALTH.md` を書く。`--issue` で label `health` の issue を書き換える |
| `scripts/health/check-skips.mjs` | QA-09 を関門（develop-preview・ci）で数秒で回す |
| `scripts/health/gate-files.mjs`・`gate-watch.mjs` | 関門を決めるファイルの一覧と、その変更の事後検知（CICD-01 ②。`gate-watch.yml`） |
| `scripts/health/collect-security.mjs` | CodeQL の alert（SEC-01。Actions の token で読む）・gitleaks（SEC-09 の差分と全履歴。規則の ID と commit の頭だけ残す）・actionlint（CICD-06）・人の確認（`quality/attestations.json`） |
| `scripts/health/migrations.mjs` | データを失う migration（DROP・DELETE・RENAME）の台帳 `quality/migration-ledger.json` との照合（DATA-01）。基準値（本番に当てた53本）は中身ごと固定 |
| `scripts/health/preflight.mjs` | 本番 Worker の反映前の関門（G-SEC-2 の worker・G-DATA-1）を release の場面で採点し、合格でなければ止める（Production Backend の preflight と apply） |
| `scripts/health/collect-prod.mjs` | 本番を外から読むだけ（鍵なし・GET と OPTIONS）: 画面のセキュリティヘッダ（SEC-06）・許可外の origin に CORS を返さない（SEC-07。許可した画面に返らなければ検査の失敗）・規約・privacy・サポートが200（OBS-05）。死活の成功率（OBS-01）は `collect-github.mjs` が health-check.yml の直近30日の run から（失敗と欠測を分ける） |
| `scripts/health/weekly.mjs` | 週1の測定（`quality-weekly.yml`）: 芯の分岐カバレッジを回し（`coverage`）、axe・WebKit・Lighthouse・同期の時間とまとめて件数・点・ID だけの証拠にする（`assemble`）。日次は `collect-github.mjs` が artifact `weekly-evidence` を読む |
| `scripts/health/bundle.mjs` | 本番と同じ形の build（Worker の宛先を埋める）を一時の場所に1回して2つを測る: PERF-01（入口から静的 import でたどった JS の gzip の合計。予算 満点 350KB・半分 450KB）と SEC-13（成果物の https・wss の宛先と CSP の通信先が `quality/egress-allow.json` の中だけ） |
| `scripts/health/ledgers.mjs` | 台帳つきの必須の照合先（ケース ID の一覧はここに持つ）と、台帳に書いたテストを vitest で走らせてケースごとに pass・fail を出す（書いたテストが見つからないケースは fail）。DATA-02・DATA-03（保存先 d1・do・r2 の数）・DATA-10・SEC-04（経路の数）・SEC-16・SEC-04.ledger。2つの台帳のテストは1回の vitest で走らせる |
| `quality/sync-cases.json` | DATA-08（reconnect）・DATA-09（converge）の台帳。ケース → E2E core のテスト。結果は関門の E2E の記録を名前で読む（`e2eCaseResults`。やり直しは最後の行） |
| `scripts/health/legal.mjs` | DOCS-07: 公開の規約・ポリシー（`app/public`）と原文（`docs/legal`）を、`quality/legal-compare.json` の start の文から終わりまで比べる。原文は Markdown の記号・引用の `>`・コメントを、公開版はタグ・nav・footer を外し、節番号と空白を除く。違えば最初の違いの前後を出す（公開している文面なので証拠に残してよい） |
| SEC-05（`ledgers.mjs` の `bodySections`・`bodyParts`） | 台帳を持たず、Worker の全経路をケースにする（入口の `guardBody` が全経路に効くので、全経路で確かめる）。`worker/test/bodyLimit.sqlite.test.js` の経路ごとのテストを、DATA・SEC-04 の台帳と同じ vitest の回で走らせ、413 を確かめた経路 / 全経路 |
| SDD-02（`worker/test/apiDoc.sqlite.test.js`） | 実の Worker に聞く: 全経路（部屋は action ごと）を店のオーナーのトークン（と運用の鍵）で GET・POST・PUT・DELETE と叩き、404 `no_route` でないメソッドを受けるメソッドとする。トークン無しで 401・403 になり、あればならないものを「認可あり」。`api-design.md` の表の行（`parseApiDocTable`）と、メソッドと認可の2分類（`docAuthClass`: 不要・無認証・任意・store存在・切符は「なし」）を照らす。役割ごとの権限は SEC-04 が見る |
| `scripts/health/lintWarnings.mjs` | CODE-02: 関門の lint とは別に、ESLint の推奨（本体の組み込みの規則のうち recommended・`@eslint/js` は入れない）と vue の recommended を警告として app・worker の `src` と `shared/` で数える（`.ts` も。`.ts` の未使用の変数は本体の規則の代わりに typescript-eslint の同じ規則で数える＝型の中の引数名を数える誤検知を避ける・User 承認 2026-12-13。Worker の `.ts` には関門の lint と同じく `worker-configuration.d.ts` の宣言の名前を渡す＝`D1Database` などを no-undef と数えない・User 承認 2026-12-13。shared は worker の ESLint で読む。テストは数えない）。vue の見た目だけの規則（`meta.type` が layout）は数えない（新しい画面で数百増えて不具合の兆しが埋もれる。入れると初回 9,768件のうち約9,000件がこれ）。基準値は `quality/lint-baseline.json`（初回 751件。関数の大きさの規則で 1029。shared を足して 1030 にし、同日 `diffConfig` を分けて 1029 に戻した）。減ったら下げてよい。2026-12-28 に関数の大きさ以外を 0 にして関門の lint でエラーにした（other 0・size 166。規則の選び方と設定は関門と同じ関数 `shared/bugPatterns.mjs` で、`.vue` も typescript-eslint の未使用の規則で数え、使わない引数の `_`・残りを取り出す分割代入・TS の `no-redeclare` は数えない・User「lintを0にしよう」）。2026-12-29 に関数の大きさも 0 にして関門の lint でエラーにした（size 0。値は `shared/bugPatterns.mjs` の `sizeRules` で関門と同じ・User「残りの164件も0にしよう」） |
| `scripts/health/licenses.mjs` | SUPP-09: app・worker の lockfile の本番の依存（dev でないもの）の `license` を `quality/license-allow.json`（User 承認 2026-12-12: MIT・ISC・Apache-2.0・BSD-2/3-Clause・OFL-1.1・Unlicense・0BSD）と照らす。SPDX の OR は1つ、AND は全部が一覧にあれば可。`license` が無いものは不明として数える |
| `scripts/health/eol.mjs` | SUPP-08: CI の node-version と `extraNodeCycles` の保守終了（endoflife.date）と、`scripts/upstream-watch.json` の deadlines のうち過ぎたもの。近いものの知らせは upstream-watch（同じ `nodeCycles` で読む） |
| `scripts/health/mustRules.mjs` | HARN-02: `quality/must-rules.json`（User 承認 2026-12-12）の機械で確かめられる MUST のうち、書いた検査が関門で走るもの。script は ci.yml か develop-preview.yml が `node <ref>` で回す、lint は規則が設定にあり app の test:gate・worker の test が eslint を回す、test は関門で走るテストのファイル。初回 22/27（検査の無い5件は理由つき） |
| `scripts/health/sessions.mjs` | HARN-04: 直近30日の作業記録のうち、対象 commit（本文の SHA か、記録を足した commit が git で引ける）・command（`node …` などか、test:gate・check-*.mjs・vitest などの名前）・結果（検証の行の件数・passed・OK など）がそろうもの。初回 135/179 |
| `scripts/health/obsidian.mjs` | KM-06: Docs to Obsidian の最後の実行が成功し、同期の対象（workflow の paths）を最後に変えた develop の commit（1時間より前のもの。測定と同期は同じ push で同時に走るため）を含み、バケットの `STATUS.md` の見出し（`# 状況` の行。先頭に文書のプロパティが付く）の sha がその実行の commit と同じ。24時間の決まりは使わない（docs を変えない日は同期が走らず、届いていても落ちるため）。バケットは quality-measure.yml が読む |
| `scripts/health/extLinks.mjs` | DOCS-05: docs・AGENTS.md・CLAUDE.md の外部 URL を node の fetch で1回ずつ（lychee は入れない）。切れ = 404・410・名前が引けない。401・403・429・5xx・時間切れは「確かでない」として数えない。パスの無い URL はホストが応えれば ok。例（`<host>`・example・localhost）とログインの要る claude.ai は見ない |
| `scripts/health/delivery.mjs` | QA-02・DX-04・CICD-02〜05（どれも参考で点にしない）: 関門（develop-preview）の直近の実行と git の履歴だけで測る。QA-02 = 直近50回の初回のうち再実行で緑になった失敗（再実行しなかった失敗は未判定、依存の手順で落ちたのは基盤、取り消しは母数の外）。DX-04 = push から deploy の job の終わりまで（直近30回の中央値）。CICD-03 = commit から本番の画面まで。CICD-02 = 24時間以内に revert か、その deploy の commit の SHA を書いた commit が続いた deploy の割合（数字だけの語は SHA と見なさない。本番エラーの増加との結び付けは OBS-02 の後）。CICD-04 = 失敗から直した commit の deploy まで。CICD-05 = 直し目的（件名が fix・revert・直す）の commit を含む deploy の割合 |
| `scripts/health/prodErrors.mjs` | OBS-02: 本番の Worker の `GET /ops/errors?days=7` の要約のうち**重大**なものの種類（指紋）の数。重大 = 記録の封が合わない（kind ledger）・サーバーの処理が投げた（source worker）・画面の例外（error・rejection・vue）で2店以上か7日で20回以上。通信の失敗（api）は数えない（User が判断を任せた 2026-12-14）。鍵 `OPS_READ_KEY` は quality-measure の別の step にだけ渡し、指紋と数だけを file に書く（文面・場所は残さない）。Ops report の収集が2日以内に成功していない・読めないときは unknown |
| `scripts/health/secretAlerts.mjs` | SEC-09.alerts: GitHub secret scanning の開いた alert の件数・番号・種類（秘密の値・場所は読まない）。鍵 `SECRET_SCAN_READ_TOKEN`（読み取りだけ）は quality-measure の別の step にだけ渡す。鍵が無い・読めないときは unknown |
| `scripts/health/notices.mjs` | 通知だけ（点にしない）: KM-02 進行中なのに作業記録が30日動いていない、REQ-04 レビュー待ちの件数と最長の日数、SEC-15 security-review.md の P0・P1 の行の数と最長の日数（行を最後に変えた日から）、ARCH-03 大きいファイルの総行数と30日前の差、OBS-04 運用の報告の「新しいエラー」にリアクションも人のコメントも無い日数 |
| `scripts/health/tsRatio.mjs` | 参考（点にしない）: ARCH-05 App・Worker・shared ごとの TS の割合（TS のファイル ÷ 製品のソースのファイル。`.vue` は `<script lang="ts">` のもの。TS-001 §11） |
| `scripts/health/leftovers.mjs` | CODE-04: 残りかす。テストだけが使う export（`_` で始まる物・すぐ上のコメントにテストと書いた口は除く）・8行以上の重複の組・`.vue` の使われない CSS（組み立てる名前・transition・lucide は除く）・現行の docs にあってコードと型の宣言に無い名前を数え、基準値 `quality/leftovers-baseline.json` と種類ごとに比べる。同じ探し方の3つ（古いモック・読まれないファイル・使われない export）は `scripts/check-leftovers.mjs` が関門で止める（User 2027-01-01） |
| `scripts/health/cycles.mjs` | 循環依存（ARCH-04）: app/src・worker/src・shared の相対の静的 import の強連結成分。動的 import とテストは数えない |
| 足した部分（Phase 4 の続き） | SEC-02（CodeQL の medium 以下・SEC-01 と同じ alert から）・SUPP-02（`collectDevAudit`: app・worker・e2e の開発も含めた critical）・CICD-08（`liveContractEvidence`: 関門の最後の成功の画面と、Production Backend の最後の apply の Worker を `check-api-contract` で突き合わせる）・CTX-02（CLAUDE.md が `@AGENTS.md` を読み、AGENTS.md と同じ行0・`CLAUDE_MAX_LINES` 40行まで）。SEC-04 は run の経路の数で採点し、台帳の部分は欠けていないことを見る（`score.mjs`） |
| `scripts/health/trend.mjs` | 前回との比較と課題の追跡（§7）。`syncIssues` が巻物と課題の issue を書く（`run.mjs --issue`）。GitHub の API は引数で渡すので、偽の API で試せる |
| `quality/authz-cases.json` | G-SEC-4 の台帳（経路・メッセージ・店の境界・取り消し → テスト）。経路のテストの多くは `worker/test/authzSweep.sqlite.test.js`。SEC-04.ledger は照合先が台帳に全部あるかを毎回読む。push の関門でも `scripts/check-ledgers.mjs` が同じ照合とテストの実在を見る |
| `quality/data-cases.json` | G-DATA-2 の台帳（tamper・deletion・finalize のケース → それを確かめるテストのファイルと名前）。テストの名前を変えたら直す |
| `quality/egress-allow.json` | SEC-13 の宛先の一覧（通信する先 connect と、文字としてあるだけの先 not_contacted。どちらも理由つき）。足すのは基準を緩める変更（User の承認） |
| `scripts/health/report.mjs` | `HEALTH.md`（中身まで）と issue の本文（点・件数・ID だけ） |
| `quality/core-files.json` | QA-03 で測る芯のファイル（記録・認証・権限・同期）。狭めるのは基準を緩める変更（User の承認） |
| `.github/workflows/quality-measure.yml` | 毎日 21:41 UTC に develop の HEAD を測り、R2 の `pantops-docs/health/` へ写す（`rclone copy`） |

- 手元で測る: `node scripts/health/run.mjs --out .health`（`.health/` は git に入れない。`--no-github`・`--no-audit`・`--no-security`・`--no-prod` で外せる。
  gitleaks・actionlint が PATH に無ければ、その部分は検査の失敗になる）
- 人の確認（API で見えない設定など）: `quality/attestations.json` に1件 `{ part, value, by, at, ref }`。`value` は機械の証拠と同じ形（例: SEC-10 は
  `{ pass, secret_scanning, push_protection, dependabot_alerts, codeql }`）。鮮度は部分の頻度で切れる（SEC-10 は月1）。User が確かめたことだけを書く
- gitleaks の除外は `.gitleaksignore`（1件ずつ fingerprint で。規則ごとは外さない。足すのは基準を緩める変更なので User の承認）
- GitHub secret scanning の alert（SEC-09.alerts）は Actions の token では読めないので、読み取りだけの鍵 `SECRET_SCAN_READ_TOKEN`（fine-grained・このリポジトリだけ・Secret scanning alerts: Read-only）で読む（User 承認 2026-12-22）。quality-measure の別の step にだけ渡し、件数・alert の番号・種類だけを file に書く（`scripts/health/secretAlerts.mjs`）。鍵が無い・期限切れ・読めないときは unknown
- テスト: `node --test scripts/health/*.test.mjs`（採点の固定データと、集め方の固定ファイル・偽の API）
- 許す差の一覧: QA-08 は `quality/e2e-config-allow.json`、QA-09 は `quality/test-skips.json`（どちらも理由つき。QA-09 は期限も）
- 近似: SUPP-01 は成果物ごとの `npm audit --omit=dev`（`deps_scope` の build の出力との照合は Phase 2）。
  DATA-07・PERF-04 は、その SHA の関門の E2E の job の記録で spec の行が全部 ✓ か（job が終わっていなければ証拠なし）
- 検査が動かなかった部分は `status: error` の証拠になり、点は付かない（unknown）。npm audit が起動できない・出力が空・形が違うときも「0件」と読まず error にする
- 指紋には採用した証拠のほか、集めようとした部分（欠測の理由が変わる）・台帳・道具の版も入る
- Windows でも動く（npm・npx は shell を通す。許可の一覧のパスは `/` で照らす）

## 10. 進め方

段階（Phase 0〜5）と現在地は [`tasks/HEALTH-001.md`](quality-foundation/tasks/HEALTH-001.md)。各 Phase の終わりに User の承認を取って次へ進む。
