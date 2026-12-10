# HEALTH-001 — 品質を続けて測る仕組み（Continuous Engineering Assessment）

- 状態の正本は [`../task-list.md`](../task-list.md)
- 起点: User 2026-12-10「継続的に品質・開発基盤・セキュリティ・設計・運用・AI 開発環境の成熟度を測る仕組み」。読み取りだけの調査と設計提案のあと、User が承認（D-072）
- 決まり: [`docs/health-assessment.md`](../../health-assessment.md)。項目と配点の正本: `quality/rubric.json`（2.0.0・13領域・111項目（点が付くもの87）・ゲート8つ）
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
- [ ] **1. 骨格**: `scripts/health`（日次の採点・出力・既存の検査の集約・DORA の近似・ブランチの保護の読み取り）、`health.yml`（日次）、
  R2 `health/` への書き込み、`docs-to-obsidian.yml` に `--exclude 'health/**'`（**必須**: 足さないと結果が消える）、`HEALTH.md`
- [ ] **2. 守り**: develop のルールセット（force push・削除の禁止）と関門の定義ファイルの変更の検知、GitHub の設定（secret scanning・push protection・Dependabot alerts・CodeQL。**User の操作**）、
  Scorecard・gitleaks・actionlint、ESLint の不具合の型、G-SEC-2・G-DATA-1 を preflight と関門へ、Actions の SHA 固定、下の「見つけたこと」の修正
- [ ] **3. 画面の品質**: axe（撮影に足す）・Lighthouse CI・coverage・WebKit の smoke・bundle の予算
- [ ] **4. 課題の追跡と四半期**: 指紋・台帳・issue の開け閉め、点の低下の通知、人の確認、AI 項目の判定と再利用、ASVS L1 の表、5軸の評価の手順（2027-Q1 に初回）
- [ ] **5. 任意**: Stryker・ZAP（ローカル）・lychee・SLSA の attestation・SBOM・SAMM の自己評価

## 見つけたこと（調査と Codex の監査・2026-12-10 に確かめた）

| 件 | 事実 | 項目 |
|---|---|---|
| develop が保護されていない | `protected: false`・必須チェック空・ルールセット空。関門の workflow を develop への push で変えられ、その push で本番の画面が出る | CICD-01・G-CHG-1 |
| 本番依存の high 2件 | `npm audit --omit=dev`（app）: dompurify・pdfjs-dist。pdfjs-dist は受容済み。dompurify は直し方を調べる | SUPP-01・G-SEC-2 |
| 関門の E2E の設定が本番と違う | E2E は `CONFIG_SPLIT=on`（`e2e/scripts/start-worker.sh`）、本番の `wrangler.toml` は `dual` | QA-08 |
| E2E の起動が確かめずに消す | `start-worker.sh` が `E2E_STATE_DIR` のフォルダを確かめずに `rm -rf` | DX-01 |
| 手元と CI の差 | `.nvmrc`・`engines` が無い（CI は Node 24）。Worker の ESLint が `dist/` を除外していない | DX-02・DX-03 |
| Actions の固定 | `uses:` 44箇所すべてタグ指定 | SUPP-04 |
| 復旧・切り戻しの演習なし | 手順書は下書き（本番実行不可と明記） | SRE-03・SRE-04・SRE-06 |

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
