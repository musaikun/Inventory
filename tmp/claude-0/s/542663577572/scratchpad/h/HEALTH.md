---
summary: 品質の測定（日次）の最新の結果。scripts/health/run.mjs が書く。手で直さない
status: 記録
---

# 品質の測定 2026-12-11

> 前提 A-1（リポジトリが公開）を確かめられなかった

- 総合 **25.9（E）**・上限 99.4・確認率 27%・信頼度 0.95
- 公開の判定: **公開保留**
- 測定: 集めた部分 23/23（検査の失敗 0・証拠なし 0）・未確認の項目 65（未実装 65）
- 対象: `c1be86dd`・基準 3.3.2・as_of 2026-12-11T02:33:35.027Z・指紋 `7141b12dddbb`
- **基準・採点・許可の一覧が変わった**（直近2日・15件）: `2ddb18fd`・`e3e22d17`・`21dffba3`・`da72c5c8`・`88de141a`・`f5c9ceb1`・`0c60a6cc`・`caee0075`・`40d14562`・`ba1fb92c`・`0ac10f92`・`08543e0f`・`a59b75c6`・`ad07b610`・`f3d17a61`。中身を確かめる
- 記録: `runs/20261211T023335Z-c1be86dd.json`・sha256 `dcd18a1abd9e8489fda5e972125b1bb1f77b6b99a97ee48af655a2836bbe158e`（R2 の写しが書き換わっていないかをこの値で確かめる）

## 見方

| 見方 | 確定 | 上限 | 確認率 |
|---|---:|---:|---:|
| コード品質 | 50.0（D） | 100.0 | 50% |
| アーキテクチャ品質 | 75.0（B） | 100.0 | 75% |
| セキュリティ | 8.7（E） | 100.0 | 9% |
| データ完全性 | 15.2（E） | 100.0 | 15% |
| ドキュメント整合性 | 42.7（E） | 100.0 | 43% |
| AI 開発基盤 | 23.5（E） | 100.0 | 24% |
| テスト品質 | 80.0（A） | 100.0 | 80% |
| CI/CD | 47.2（E） | 100.0 | 47% |
| 運用・信頼性 | 0.0（E） | 100.0 | 0% |
| パフォーマンス | 0.0（E） | 100.0 | 0% |
| コスト効率 | 0.0（E） | 100.0 | 0% |
| 本番運用準備度 | 11.5（E） | 100.0 | 12% |

## 領域

| 領域 | 重み | 確定 | 上限 | 確認率 | 合格 | 一部 | 不合格 | 未確認 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| D01 要件・仕様契約 | 0.06 | 22.2 | 100.0 | 22% | 1 | 0 | 0 | 6 |
| D02 設計・コード保守性 | 0.07 | 62.5 | 100.0 | 63% | 3 | 0 | 0 | 3 |
| D03 同期・データ完全性 | 0.14 | 15.2 | 100.0 | 15% | 1 | 0 | 0 | 9 |
| D04 PWA・操作・アクセシビリティ | 0.05 | 0.0 | 87.5 | 13% | 0 | 0 | 1 | 5 |
| D05 文書と引き継ぎ | 0.1 | 55.0 | 100.0 | 55% | 5 | 0 | 0 | 4 |
| D06 AI の作業環境と検証 | 0.1 | 23.5 | 100.0 | 24% | 2 | 0 | 0 | 5 |
| D07 品質保証 | 0.07 | 80.0 | 100.0 | 80% | 2 | 0 | 0 | 1 |
| D08 認証・認可・製品セキュリティ | 0.14 | 0.0 | 100.0 | 0% | 0 | 0 | 0 | 14 |
| D09 サプライチェーン | 0.07 | 26.1 | 100.0 | 26% | 2 | 0 | 0 | 4 |
| D10 変更管理・開発環境 | 0.06 | 47.2 | 100.0 | 47% | 5 | 0 | 0 | 3 |
| D11 監視・復旧 | 0.09 | 0.0 | 100.0 | 0% | 0 | 0 | 0 | 8 |
| D12 性能・容量 | 0.04 | 0.0 | 100.0 | 0% | 0 | 0 | 0 | 2 |
| D13 費用・運用負担 | 0.01 | 0.0 | 100.0 | 0% | 0 | 0 | 0 | 1 |

## ゲート

| ゲート | 状態 | 内訳 |
|---|---|---|
| G-CHG-1 本番に出す道（事後検知） | 未確認 | G-CHG-1.R1: 未確認（未実装）<br>G-CHG-1.R2: 未確認（未実装）<br>G-CHG-1.R3: 未確認（未実装）<br>G-CHG-1.R4: 未確認（未実装） |
| G-SEC-1 秘密 | 未確認 | G-SEC-1.R1: 未確認（未実装）<br>G-SEC-1.R2: 未確認（未実装）<br>G-SEC-1.R3: 未確認（未実装）<br>G-SEC-1.R4: 未確認（未実装） |
| G-SEC-2 配る依存 | 未確認 | G-SEC-2.R1@app-pages: 未確認（未実装）<br>G-SEC-2.R1@worker: 未確認（未実装） |
| G-SEC-3 SAST | 未確認 | G-SEC-3.R1: 未確認（未実装） |
| G-SEC-4 認可・店の境界 | 未確認 | G-SEC-4.R1: 未確認（未実装）<br>G-SEC-4.R2: 未確認（未実装）<br>G-SEC-4.R3: 未確認（未実装） |
| G-DATA-1 データを失う migration | 合格 | G-DATA-1.R1: 合格 |
| G-DATA-2 確定・封・削除の不変条件 | 未確認 | G-DATA-2.R1: 未確認（未実装）<br>G-DATA-2.R2: 未確認（未実装）<br>G-DATA-2.R3: 未確認（未実装） |
| G-DATA-3 本番の D1 | 判定しない |  |

## 不合格（1）

| 項目 | 点 | 値 |
|---|---:|---|
| UX-02 拡大を禁止しない | 3 | push: {"pass":false,"viewport":"width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"} |

## 未確認（65）

- 未実装（65）: REQ-01・REQ-02・REQ-05・SDD-02・SDD-03・SDD-04・ARCH-04・CODE-02・CODE-03・DATA-02・DATA-03・DATA-04・DATA-05・DATA-06・DATA-07・DATA-08・DATA-09・DATA-10・UX-01・UX-05・UX-06・UX-07・UX-09・DOCS-05・DOCS-07・KM-05・KM-06・AGENT-01・AGENT-05・CTX-02・HARN-02・HARN-04・QA-04・SEC-01・SEC-02・SEC-03・SEC-04・SEC-05・SEC-06・SEC-07・SEC-08・SEC-09・SEC-10・SEC-12・SEC-13・SEC-14・SEC-16・SUPP-01・SUPP-02・SUPP-08・SUPP-09・CICD-01・CICD-06・CICD-08・OBS-02・OBS-03・OBS-05・OBS-06・SRE-01・SRE-03・SRE-04・SRE-06・PERF-02・PERF-04・FIN-06

## 合格（21）

| 項目 | 点 | 値 |
|---|---:|---|
| SDD-01 画面が呼ぶ経路が同じ commit の Worker に全部ある | 6 | push: {"pass":true} |
| ARCH-01 依存の向きの違反0 | 6 | push: {"pass":true} |
| ARCH-02 新規500行以下・基準値を超えない | 3 | push: {"pass":true} |
| CODE-01 ESLint の error 0 | 6 | push: {"pass":true,"codes":{"app":0,"worker":0}} |
| DATA-01 データを失う migration に、意図・前提・検証が結び付いている | 10 | ledger: {"checked":0,"flagged":[],"missing":[],"mismatch":[],"incomplete":[],"no_test":[],"red":[],"baseline":"ok","pass":true} |
| DOCS-01 相対リンク切れ0 | 3 | push: {"pass":true} |
| DOCS-03 文書に書いた定数値がコードと一致 | 3 | push: {"pass":true} |
| DOCS-06 先頭プロパティの欠落0 | 1 | push: {"pass":true,"n":0} |
| KM-01 タスクと作業記録の整合 | 3 | daily: {"n":0} |
| KM-03 decisions の索引と本文が一致 | 1 | push: {"pass":true,"rows":72,"files":72,"bad":[],"noFile":[],"noRow":[],"dup":[]} |
| AGENT-02 version と lockfile の2箇所が一致 | 1 | push: {"pass":true,"package":"0.284.56","lock":"0.284.56","lockRoot":"0.284.56"} |
| CTX-01 毎回読む量が予算以内で、前提に届く | 3 | push: {"v":329,"agents":225,"status":104} |
| QA-08 関門の E2E の設定が本番と同じ | 6 | push: {"pass":true,"diffs":[{"var":"REGISTRATION_CLOSED","prod":"1","e2e":"0"}],"outside":[],"fingerprint":"7e48d01bda5ae24cbb7152def8c4cd2dece824bf5bc330f92f4996608cc37d90"} |
| QA-09 関門のテストを黙って止めていない | 6 | push: {"pass":true,"files":365,"found":0,"outside":[]} |
| SUPP-04 Actions を commit の SHA で固定 | 3 | weekly: {"num":48,"den":48} |
| SUPP-05 全 package に lockfile があり CI は `npm ci` | 3 | push: {"pass":true,"packages":["app","e2e","worker"],"noLock":[],"installs":[]} |
| CICD-07 全 workflow が最小権限 | 6 | push: {"pass":true,"bad":[]} |
| CICD-10 本番 Worker・D1 の反映に人の操作と確認語が要る | 6 | monthly: {"pass":true,"triggers":["workflow_dispatch"],"confirm":true} |
| DX-01 E2E の起動が想定外のフォルダを消さない | 3 | push: {"pass":true,"unguarded":[],"test":true} |
| DX-02 手元と CI の Node の版がそろう | 1 | push: {"pass":true,"nvmrc":"24","engines":[],"workflows":["24"]} |
| DX-03 生成物で lint が止まらない | 1 | push: {"pass":true,"missing":[]} |

## 参考（26）

| 項目 | 点 | 値 |
|---|---:|---|
| REQ-04 User 待ち（判断・実機確認）の一覧と経過日数 | 0 |  |
| ARCH-03 大きいファイルの総行数 | 0 |  |
| DOCS-04 古い候補の数 | 0 | daily: {"n":0} |
| KM-02 30日動いていない進行中のタスク | 0 |  |
| AGENT-03 四半期の評価の次の期限 | 0 |  |
| QA-01 関門の最新の結果 | 0 |  |
| QA-02 関門の不安定率5%以下 | 6 |  |
| QA-03 芯の重要な分岐のカバレッジ | 3 |  |
| SEC-15 security-review.md の P0・P1 の滞留 | 0 |  |
| SUPP-06 OpenSSF Scorecard の集計点 | 0 |  |
| CICD-02 本番の変更失敗率 | 6 |  |
| CICD-03 変更のリードタイムの中央値 | 0 |  |
| CICD-04 本番の失敗からの復旧時間 | 3 |  |
| CICD-05 手戻り率 | 0 |  |
| CICD-09 公開 gate の合格数 | 0 |  |
| CICD-11 CI の失敗率（参考） | 0 |  |
| DX-04 develop の push から本番の画面まで中央値10分以下 | 1 |  |
| OBS-01 死活監視の成功率 | 6 |  |
| OBS-04 運用の報告 issue の未対応日数 | 0 |  |
| PERF-01 最初に読む JS が予算以内 | 3 |  |
| PERF-03 同期の往復時間の回帰 | 1 |  |
| FIN-01 CI の月間の実行時間 | 0 |  |
| FIN-02 Cloudflare の利用量が無料枠に収まる見込み | 3 |  |
| FIN-03 有料サービスの一覧 | 0 |  |
| FIN-04 評価の AI 項目のトークン | 0 |  |
| FIN-05 店あたりの原価 | 0 |  |
