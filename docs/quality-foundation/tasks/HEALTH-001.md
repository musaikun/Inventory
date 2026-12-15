# HEALTH-001 — 品質を続けて測る仕組み（Continuous Engineering Assessment）

- 状態の正本は [`../task-list.md`](../task-list.md)
- 起点: User 2026-12-10「継続的に品質・開発基盤・セキュリティ・設計・運用・AI 開発環境の成熟度を測る仕組み」。読み取りだけの調査と設計提案のあと、User が承認（D-072）
- 決まり: [`docs/health-assessment.md`](../../health-assessment.md)。項目と配点の正本: `quality/rubric.json`（3.4.0・13領域・113項目（点が付くもの88）・証拠の部分124・ゲート8つ）
- 進め方: 各 Phase の終わりに User の承認を取って次へ進む。どこで止めても、それまでの分は単独で役に立つ

## Phase

- [x] **0. 決める**（2026-12-10）: 仕様・基準 1.0.0・出典（`sources.json`）・受容（pdfjs-dist・期限 2027-03-10）・D-072
  - User の判断: ランク表は無い → S90・A80・B70・C60・D50 で作った。develop の守り方は速さを落とさない方（PR を求めない）。5軸は Codex が下書き・User が確認
  - 原典の確認: SAMM 2.2.0・DSOMM 5.0.2・SSDF v1.2 は草案のまま・WCAG 2.2（2024-12-12）はページで確かめた。
    ISO 25010 の特性名・DSOMM の次元・Scorecard の重みの一部は自動で取れず未確認（`sources.json` の note）
- [x] **0b. 見直し**（2026-12-10）: Codex の見直しと Claude の見直しを比べ、User が承認して基準を 2.0.0 に
  - User の判断: 領域は日次も四半期も13にそろえる（Codex 案は日次13・四半期20）。develop への push は止めず、ゲートの不合格は「公開保留」と issue。
    秘密は push protection で止める。App の依存の high は今は通知、正式公開の判定で止める
  - 中身: 削除21・参考（info）14・閾値待ち（provisional）7・追加7（DATA-09・DATA-10・SEC-16・UX-09・SRE-06・AGENT-05・CICD-11）。
    評価の時刻を入力に、unknown に理由、B・T・R・C を数値の欄で、ゲートを4つの状態に、受容をアドバイザリ単位に（`rubric-changelog.md`）
  - 原典: ISO 25010（9特性・一部）・DSOMM の6次元・Scorecard v5.7.0 と重み・ASVS 5.0.0 の17章・WCAG 2.2 を Codex が確かめた（`sources.json`）
  - Phase 1 の範囲: 今ある検査の結果から採れる15〜20項目だけ作る。完了の条件は「固定した少数の証拠で同じ点が出る・欠測が合格にならない・重大な回帰が総合に隠れない」
- [x] **0c. 2回目の見直し**（2026-12-10）: Codex と Claude の2回目の見直しを User が承認して 3.0.0 に
  - User の判断: 正式公開での受容は依存（G-SEC-2）だけ許す。関門の変更の検知器は完全な独立を求めず、最後の成功の監視と自分のファイルの検知で足す
  - 直したもの: 入れ忘れた REQ-05（D-027）・QA-09（テストの skip）・ゲートを必須の証拠の台帳で判定・証拠の部分ごとの鮮度・対象外の誤り・同期の必須ケースを分ける・CICD-02 の分母（`rubric-changelog.md`）
- [x] **0d. 3回目の見直し**（2026-12-10）: Codex の結論は「Phase 1 に入ってよい」。その前に直すもの（ゲートの required の形・証拠の部分の ID と場面・候補の選び方・成果物と受容の照合）を 3.1.0 に入れた。
  Phase 1 の中で直すもの: reuse_paths は使い回しが要る項目から書く・四半期の自動化の軸は Phase 4 で決める
- [x] **0e. 4回目の見直し**（2026-12-10）: Codex の結論は「Phase 1 に入ってよい」。その前に直すもの（公開時の audit の SHA・場面に当たらない項目の集計）を 3.2.0 に入れた
- [ ] **1. 骨格**: 最初に**基準の検査**（ID の重複・参照切れ・重みの合計・採点の種類ごとの欄・na と on_empty の整合・ゲートの状態・影響の上限。
  雛形は今回の生成で使った検査）。次に `scripts/health`（日次の採点・出力）、`quality-measure.yml`（日次。`health-check.yml` と紛れるので名を変えた）、R2 `health/` への書き込み、
  `docs-to-obsidian.yml` に `--exclude 'health/**'`（**必須**: 足さないと結果が消える）、`HEALTH.md`
  - 最初に作る19項目（Codex 案）: SDD-01・ARCH-01・ARCH-02・CODE-01・DATA-07・UX-02・DOCS-01・DOCS-03・DOCS-04（参考）・DOCS-06・AGENT-02・
    QA-01（参考）・SUPP-04・SUPP-05・CICD-10・CICD-11（参考）・DX-02・DX-03・PERF-04。CICD-01 は保護の設定だけ先に読める（検知がそろうまで合格は出ない）
  - Actions から個々のテストの結果が取れなければ、隔離したローカルで対象を指定して走らせるか、unknown にする
  - Codex の4回目で「Phase 1 の中で直す」とされたもの（固定データで決める）:
    証拠の1件の型（場面・as_of・候補 SHA・環境・部分 ID・成果物 ID・取得時刻・来歴・取得の結果・型付きの測定値やケースの結果。候補の集合を入力にし、並べ替えても同じ結果）、
    複数の部分の項目で「確かめた fail」と「別の部分の unknown」が混ざるときと、SEC-10.settings の欄の一部が欠けるときの状態・点・確認率、
    台帳の完全性（区分ごとの必須ケース ID。台帳が無い・必須ケースが欠ける・実行結果が欠けるを区別）
  - 完了の条件: 固定した証拠で同じ点が出る・欠測が合格にならない・既知の違反／欠測／有効な受容がそれぞれゲートの表示に正しく出る（固定の証拠の組で test する）
  - **作ったもの（2026-12-10）**: `scripts/health/`（基準の検査・採点・集める3つ・表示・実行）、`quality-measure.yml`、
    `docs-to-obsidian.yml` の `--exclude 'health/**'`、許す差の一覧 `quality/e2e-config-allow.json`（QA-08）・`quality/test-skips.json`（QA-09）。
    テスト20件（採点の固定データ13・集め方の固定ファイルと偽の API 7。下の依頼で23件）。集める項目は計画の19に QA-08・QA-09・CICD-07・KM-01・KM-03・CTX-01・AGENT-02・SUPP-01・CICD-01 ①を足した27項目
  - 手元の1回目（`40d14562`・基準 3.3.1）: 総合 確定 **24.1（E）**・上限 94.5・確認率 30%・公開保留。
    不合格 UX-02・QA-08・SUPP-04・CICD-07・DX-02、ゲート G-CHG-1 不合格・G-SEC-2 受容つき合格・他は未確認（未実装）。
    参考: 関門の初回の失敗率 16.8%（直近30日・28/167。取り消し61は除く）・毎回読む量 328行
  - Codex の依頼（2026-12-10）で固定したもの: 部分が混ざる項目（B は確かめた違反＋欠測で fail、合格＋欠測で unknown。T・R・C はそろうまで unknown）と、
    台帳つきのゲート（台帳が無い → unknown・照合先のケースが台帳に無い → fail・台帳は完全で実行の証拠が無い → unknown）。
    照合先の定義は `health-assessment.md` §5。テスト23件。unknown の項目は欠けた部分と理由（`missing`）を持つ
  - Actions での初回（2026-12-10・User の手動）: 成功。issue #11・R2 `health/` への写しを確かめた。検査の失敗2（DATA-07・PERF-04）は、
    Actions の新しい gh が job の記録の端末の制御文字を拒んでいたため（`--allow-escape-sequences` を使える版でだけ付けて直した）。
    R2 への写しは1回目の試行が `NotImplemented` で2回目に通る（既存の docs の同期でも同じ。rclone の版を疑う・未対応）
  - Codex の確認（2026-12-11・`f5c9ceb1`・Windows）で見つかった誤合格を直した: npm audit が起動できないと「0件・成功」になっていた（App・Worker）／
    正式公開で SRE-03・SRE-06（release_requires）の証拠が無くても「準備済み」になっていた（採点が読んでいなかった）／
    集めようとした部分が指紋に入っていなかった／Windows のパス区切りで許可済みの skip を違反にしていた。テスト27件
  - 不合格4つを直した（2026-12-11・User「たのむ」）: DX-02（`.nvmrc`）・CICD-07（write を job へ）・SUPP-04（SHA で固定）・QA-08（E2E を dual に。on は `test:split` で容量のテストだけ）
  - 残り（旧）: Actions での初回の実行（セッションからは起動できない＝403。定時 21:41 UTC か User の手動）。
    実際の台帳（authz・data）と照合先の数え上げは Phase 4
  - ChatGPT の見直し（2026-12-10）で足したもの: CICD-01 ② の見張るファイルに `quality/**`・`scripts/health/**`（基準 3.3.2）と AGENTS.md の決まり、
    日次の報告の先頭に基準・採点・許可の一覧の直近2日の変更、関門に基準の検査・採点のテスト・QA-09（`check-skips.mjs`）、
    測定の成否（集めた部分・検査の失敗・証拠なし）を点と別に、1回の記録を上書きしない名前にして sha256 を issue に。
    指摘のうち証拠の鮮度・点と確認率の分離・日次と公開の分離・標準との対応（`refs`）は実装・設計済みだった
- [ ] **2. 守り**（2026-12-11 に着手・User「phase をすべて終わらせる」）。済み: 関門の定義の変更の検知（`gate-watch`・CICD-01 ②）、DX-01、
  定時が来ない日の測定（関門の後に1日1回）、不合格4つ（DX-02・CICD-07・SUPP-04・QA-08）、
  G-SEC-2（Worker）・G-DATA-1 を Production Backend の preflight へ（`scripts/health/preflight.mjs`・migration の台帳 `quality/migration-ledger.json`。基準値 53本）。
  CodeQL の alert（SEC-01）・gitleaks（SEC-09 の差分と全履歴）・actionlint（CICD-06）・人の確認の読み込み（SEC-10）。
  不具合の型（CODE-03。`shared/bugPatterns.mjs`・既存13か所を動きを変えずに `shared/dateKey.js` へ）、gitleaks の誤検知1件の除外（`.gitleaksignore`。User 承認 2026-12-11）。
  User の GitHub 設定（2026-12-11 済み）: develop の ruleset（削除・force push の禁止。API で確認）、Secret Protection・Push protection・Dependabot alerts・CodeQL（人の確認として `quality/attestations.json`）。
  User の判断待ち: secret scanning の alert を読む鍵（SEC-09.alerts）
  - 計画: develop のルールセット（force push・削除の禁止）と関門の定義ファイルの変更の検知、GitHub の設定（secret scanning・push protection・Dependabot alerts・CodeQL。**User の操作**）、
  Scorecard・gitleaks・actionlint、ESLint の不具合の型、G-SEC-2・G-DATA-1 を preflight と関門へ、Actions の SHA 固定、下の「見つけたこと」の修正
- [ ] **3. 画面の品質と本番の実測**: axe（撮影に足す）・Lighthouse CI・coverage・WebKit の smoke・bundle の予算。
  - 2026-12-11 着手（User「頼みます」）。鍵の要らない部分: `quality-weekly.yml`（週1・artifact `weekly-evidence`）に axe（UX-01）・WebKit の smoke（UX-06）・
    Lighthouse（PERF-02）・同期の往復時間（PERF-03）・芯の分岐カバレッジ（QA-03。`quality/core-files.json` の20ファイル）。日次は最後の成功の run の artifact を読む。
    PERF-01 は日次で `bundle.mjs`（予算 満点 350KB・半分 450KB。User 承認 2026-12-11・基準 3.4.0）。手元の初回: axe の critical・serious 19件（規則×画面）・Lighthouse 82・
    同期 p95 26ms・カバレッジ 67.7%・最初に読む JS 411KB（gzip）。axe の違反を直すのは画面の作業として別に積む
  本番の実測（D11・D12。ChatGPT の見直しで予定に入れた）: 本番エラーの件数（Ops report の口を使い回す・OBS-02）、死活（health-check の結果・OBS-01）、
  Cloudflare の実測（API の応答時間・エラー率・同期の失敗率）、SLO（SRE-01）。Cloudflare の読み取りだけの API トークンが要る（**User の承認**）
- [ ] **4. 課題の追跡と四半期**（2026-12-11 着手・User「つづけよう」。順: A 本番を外から読む → B 外部の宛先 → C 台帳 → D 点の低下と課題の追跡）。
  済み: A の SEC-06・SEC-07・OBS-05（`collect-prod.mjs`）・OBS-01（health-check の直近30日）。SEC-06 で本番の画面に HSTS が無いのを見つけて足した。B の SEC-13（`bundle.mjs`・`quality/egress-allow.json`。通信先5・文字だけの先12）。
  C の G-DATA-2（`ledgers.mjs`・`quality/data-cases.json`。12ケース。足りなかった封の「1行消す」「順を入れ替える」のテストを足した）。G-SEC-4（`quality/authz-cases.json`。経路65・メッセージ24・店の境界51・取り消し6。全経路を叩く `authzSweep`・取り消しの `authzRevocation` を足した。WS の未参加の一覧に note・guests_closed が抜けていたのを足した）。
  D の点の低下の通知と課題の追跡（`trend.mjs`。巻物の本文に前回の状態、ゲートの不合格と致命・高は `health-finding` の issue、2回続けて見えなければ閉じる）。
  続き（2026-12-12）: SEC-04 が採点されていなかった（R 型で部分が2つのまとめ方が無い）のを直した。SEC-02・SUPP-02・CICD-08・CTX-02・ARCH-04 を集める。ARCH-04 で循環1件（worker の authHandler → staffHandler → tokenRotation）。
  DATA-08・09（`quality/sync-cases.json`。E2E core に `room-converge.spec.js` の3件: ゲストの入り直し・切れている間の入力・同じ品目の同時入力の収束）。
  DOCS-07（`legal.mjs`・`quality/legal-compare.json`）。比べると原文と公開版が7か所ずれていた（公開版が後から直した言い回し）。原文を公開版に合わせた。
  ARCH-04 の循環を直した（認証の部品を `worker/src/credentials.js` へ。動作は変えない）。SEC-05（入口の本文の上限 `bodyLimit.js`。経路ごとにばらつき・上限の無い経路があったのを、認証より前に全経路で断る形にした。全65経路で 413 を確かめる）。
  SDD-02（実の Worker に経路・メソッド・認可を聞いて api-design.md の表と照らす `apiDoc.sqlite.test.js`。表に無かった `/errors`・`/ops/errors`・`purge-unfinished` を足した。`/room/:code/ws` は GET だけ、`/health` は GET・HEAD だけに締めた。経路が無い 404 に `code: no_route`）。
  CODE-02（`lintWarnings.mjs`・基準値 `quality/lint-baseline.json` 751件。見た目だけの vue の規則は数えない）。
  SUPP-09（`licenses.mjs`・`quality/license-allow.json`。一覧は User 承認 2026-12-12）。SUPP-08（`eol.mjs`。upstream-watch と Node の版の読み方を共有）。
  HARN-02（`quality/must-rules.json`・`mustRules.mjs`。関門に `scripts/check-rules.mjs` と Worker の lint（Math.random・passThroughOnException）を足した。22/27）。
  HARN-04（`sessions.mjs`・135/179）・KM-06（`obsidian.mjs`・quality-measure がバケットの STATUS.md を読む）・DOCS-05（`extLinks.mjs`・切れ1: Pro Review の Worker が今いない）。
  本番に出す道の実測（`delivery.mjs`・QA-02・DX-04・CICD-02〜05。初回: 不安定0/33・未判定3、push から画面まで中央値2.1分、変更失敗率0.7%（1/141）、手戻り19%）と通知（`notices.mjs`・KM-02・REQ-04・SEC-15・ARCH-03・OBS-04）。
  OBS-02（`prodErrors.mjs`。重大の分け方は User が任せた。本番の Worker に鍵 `OPS_READ_KEY` が入るまで unknown）・AGENT-03（四半期の記録を `docs/quality-foundation/assessments/` に置く。R2 へは docs の同期で写る）・CODE-02 の基準値を 1025 → 915 に下げた・UX-01 の証拠に画面と要素の selector を足した。
  User 待ち: 鍵 `OPS_READ_KEY`（32文字以上）を GitHub の secret に入れ、Production Backend の apply で Worker に写す（OBS-02 と Ops report のエラーの一覧が読めるようになる）。
  残りの計画: 人の確認、AI 項目の判定と再利用、ASVS L1 の表、5軸の評価の手順（2027-Q1 に初回）。
  **配点の当て直し**（Codex の指摘 2026-12-11・手順は User の承認待ち）: 四半期に1回、直近の事故・不具合（`lessons.md`・Ops report の新しいエラー・実使用の不具合の修正）を1件ずつ、
  どの項目・ゲートが捉えた／捉えるべきだったかの表にする。捉えられない事故が続く領域は項目を足す候補、事故に一度も結び付かない重い項目は配点を下げる候補（変えるなら基準の版を上げる）
- [ ] **5. 任意**: Stryker・ZAP（ローカル）・lychee・SLSA の attestation・SBOM・SAMM の自己評価

## 見つけたこと（調査と Codex の監査・2026-12-10 に確かめた）

| 件 | 事実 | 項目 |
|---|---|---|
| develop が保護されていない | `protected: false`・必須チェック空・ルールセット空。関門の workflow を develop への push で変えられ、その push で本番の画面が出る | CICD-01・G-CHG-1 |
| 本番依存の high 2件 → 1件 | `npm audit --omit=dev`（app）: dompurify（posthog-js 経由）は 2026-12-10 に 3.5.1 へ上げて解消（lockfile だけ）。残る pdfjs-dist は受容済み | SUPP-01・G-SEC-2 |
| 関門の E2E の設定が本番と違う（2026-12-11 に直した） | E2E は `CONFIG_SPLIT=on`（`e2e/scripts/start-worker.sh`）、本番の `wrangler.toml` は `dual` → E2E を dual に、on は容量のテストだけ別に | QA-08 |
| E2E の起動が確かめずに消す（2026-12-11 に直した） | `start-worker.sh` が `E2E_STATE_DIR` のフォルダを確かめずに `rm -rf` → `clean-state.sh` が e2e/ の下か `e2e-state*` だけを消す（テストあり） | DX-01 |
| 手元と CI の差（2026-12-11 に直した） | `.nvmrc`・`engines` が無い（CI は Node 24）→ `.nvmrc` を 24 に。（Worker の ESLint の `dist/` は誤りだった: Worker は `dist/` を作らず、出力の `.wrangler/` は除外済み。試しの測定で確かめた） | DX-02 |
| Actions の固定（2026-12-11 に直した） | `uses:` 44箇所すべてタグ指定 → 46箇所を commit の SHA に（後ろに `# vN.x.y`。Upstream watch はこの注記でメジャーを見る） | SUPP-04 |
| workflow の権限（2026-12-11 に直した） | 5本の最上位に write → write は要る job にだけ | CICD-07 |
| 復旧・切り戻しの演習なし | 手順書は下書き（本番実行不可と明記） | SRE-03・SRE-04・SRE-06 |

| リポジトリが一時 private だった | 2026-12-10 の試しの測定で、GitHub Free の private と分かった。ルールセット・CodeQL・push protection が無料で使えず、Actions は直近7日で少なくとも約2,500分（無料枠は月2,000分）。User が同じ日に public に戻した | 基準の前提 A-1 |

## 試しの測定（2026-12-10・基準 3.2.0・`0ac10f92`・手作業）

Phase 1 の前に、今ある検査で採れる17項目とゲートを手で測った（リポジトリは変えていない）。
総合 確定 **14.5（E）**・上限 96.6・確認率 18%。不合格は UX-02（拡大の禁止）・SUPP-04（SHA 固定 0/44）・DX-02（Node の版）・CICD-01（保護なし）。
ゲート: 不合格 G-CHG-1・G-SEC-2（App の dompurify の high。pdfjs-dist は受容・緩和のテストは HEAD で緑）、未確認 G-SEC-1・3・4・G-DATA-1・2、G-DATA-3 は公開時だけ。
参考: 関門の初回の失敗率 22%（直近30日・15/68）。この値は正式な初回ではない（採点の関数がまだ無い）

Codex も同じ commit を別に試しに測った: 確定 **18.3**・上限 93.2・確認率 25.1%（合格14・不合格8・未確認65）。2人の結果の食い違い:
- **DX-03**: Codex は不合格（Worker の ESLint に `dist/` が無い）、Claude は合格（Worker は `dist/` を作らない）。基準の文言「Worker の dist/ 等」が両方に読めた → 3.3.1 で出力のフォルダを名指しにした（Worker は `.wrangler`）
- **CICD-07・DX-01**: Codex だけが測り、どちらも不合格（workflow 5本の最上位に write、`start-worker.sh` の確かめない `rm -rf`）。Claude は測っていなかった
- **DATA-07・PERF-04**: Claude は CI のログ（per_sha の証拠）で合格、Codex は Windows で E2E が起動できず未確認。証拠の取り方で確認率が変わる
- **CICD-01**: Claude は不合格（保護なし）、Codex は数えていない（その時 private でルールセットが読めなかった）
- Codex の手元で Worker の台帳の障害注入テスト1件が既定の5秒で時間切れ（CI では通る）。遅い機械で不安定になりうる

## 基準点（四半期の層・基準の版 0）

Codex の成熟度監査（2026-12・`develop@d5038d68`・v0.284.37）。総合 **65.6（C）**・確認率77%（77/100軸）・信頼度 中。
5軸は 方針15／実装25／実効性30／自動化20／保守性10。目安の5段階に丸めておらず、領域も20のまま。基準 2.0.0（13領域）とは比べない。

| 領域 | 方針 | 実装 | 実効性 | 自動化 | 保守性 | 点 | 確認 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 01 要件工学 | 11 | 17 | 19 | 11 | 8 | 66 | 4/5 |
| 02 アーキテクチャ | 12 | 19 | 20 | 9 | 8 | 68 | 5/5 |
| 03 コード品質 | 10 | 16 | 17 | 9 | 7 | 59 | 4/5 |
| 04 データ設計・完全性 | 13 | 21 | 23 | 10 | 8 | 75 | 4/5 |
| 05 UI/UX | 9 | 16 | 16 | 8 | 7 | 56 | 3/5 |
| 06 Docs as Code | 14 | 22 | 25 | 18 | 9 | 88 | 5/5 |
| 07 知識管理 | 14 | 22 | 24 | 17 | 9 | 86 | 4/5 |
| 08 仕様駆動開発 | 11 | 16 | 18 | 13 | 7 | 65 | 5/5 |
| 09 Harness Engineering | 13 | 20 | 22 | 17 | 8 | 80 | 5/5 |
| 10 Context Engineering | 14 | 22 | 24 | 16 | 9 | 85 | 5/5 |
| 11 Agentic Engineering | 11 | 17 | 18 | 10 | 8 | 64 | 3/5 |
| 12 品質保証 | 13 | 20 | 22 | 14 | 8 | 77 | 4/5 |
| 13 DevSecOps・セキュリティ | 11 | 18 | 19 | 10 | 7 | 65 | 4/5 |
| 14 サプライチェーン | 9 | 12 | 12 | 8 | 6 | 47 | 3/5 |
| 15 DevOps・CI/CD | 13 | 19 | 22 | 12 | 7 | 73 | 4/5 |
| 16 開発者体験・生産性 | 10 | 17 | 19 | 11 | 7 | 64 | 4/5 |
| 17 Observability | 9 | 15 | 14 | 9 | 6 | 53 | 3/5 |
| 18 SRE・信頼性 | 8 | 10 | 9 | 6 | 5 | 38 | 3/5 |
| 19 性能・拡張性 | 9 | 14 | 14 | 6 | 6 | 49 | 3/5 |
| 20 FinOps・運用効率 | 7 | 7 | 7 | 5 | 4 | 30 | 2/5 |

グループ: 設計・実装 64.8／ドキュメント・知識管理 79.7／AI 開発基盤 76.3／品質保証・セキュリティ 63.0／開発・運用基盤 51.2。

日次の層の値はまだ無い（1.0.0 で見込んだ 35.5点は 2.0.0 では使わない）。正式な初回は Phase 1 の最初の実行で出る。
