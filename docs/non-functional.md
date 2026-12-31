---
summary: 非機能要件（信頼性・可用性・復旧・性能・保持・監視・互換）。目標は User 判断待ちの案
status: 現行
covers:
  - worker/src/constants.ts
  - worker/wrangler.toml
  - app/index.html
  - app/src/utils/iosInputZoom.ts
  - app/public/_headers
  - app/vite.config.mjs
reviewed: 2026-12-21
---

# 非機能要件

- **Status:** 現行（2026-12-09 作成）。「現状」は実装の事実、「目標」の多くは **案（User 判断待ち）**
- **Role:** 機能の外側の約束（止まらない・消えない・速い・守る・直せる）を1か所にまとめる。詳細は各正本へリンクする
- **Source of truth:** 数値は `worker/src/constants.ts`・`worker/wrangler.toml`・`app/public/_headers`・workflow。
  矛盾したらコードが正（D-028）。判断の根拠は `quality-foundation/decisions.md`
- **照合基準:** `develop@d2dd58e`（App 0.284.12）

製品の優先（AGENTS.md）から、非機能の重みは **記録の信頼性 ＞ 可用性 ＞ 性能** の順に置く。

## 1. 記録の信頼性（消えない・あとから書き換えられない）

| 項目 | 現状（事実） | 根拠 |
|---|---|---|
| 変更の記録 | 「誰が・いつ・何を・前→後」を追記だけの表に残す | D-054 |
| 改ざんの検出 | 記録の封（ハッシュの鎖）と端末の控え。完了した棚卸の操作ログの指紋も鎖に入れる | D-063・`shared/ledgerHash.ts`・`shared/auditDigest.ts` |
| 時刻 | 記録の時刻はサーバーが刻む（`serverNow`） | `docs/sync-spec.md` |
| オフライン中の操作 | 端末に残し、戻ったら品目ごとにマージ（相手は `rev`、自分は `updatedAt`） | SYNC-005 |
| 訂正できる期間 | 棚卸結果の訂正 3日（`RESULT_WINDOW_DAYS`）、取り消した入出庫の復元 24時間（`MOVEMENT_RESTORE_WINDOW_MS`） | `constants.ts` |

**目標（案）:** 確定した記録を失う・黙って書き換わる事故 0 件。封の検証を定期的に回す（今は仕組みだけで定期検証なし）。

## 2. 可用性

| 項目 | 現状（事実） |
|---|---|
| 構成 | Cloudflare Pages（画面）＋ Worker・Durable Objects・D1・R2。すべて Cloudflare の管理下で、自前のサーバーなし |
| plan | **Free plan**（D-020）。SLA なし |
| 死活確認 | `Worker Health Check` が6時間ごとに公開 Worker を外から叩く。落ちると GitHub の失敗通知だけ（`docs/ci-cd.md`） |
| 止まったときの画面 | localStorage の写しで表示を続け、オフラインの操作は戻ってからマージ |
| 本番への出し方 | develop への push がそのまま本番の画面（D-069）。関門（E2E core＋smoke・芯の unit・経路の突き合わせ）を通らないと出ない |

**目標（案）:** 月間 99.5%（個人・小規模店向け、Cloudflare に依存する前提で現実的な値）。
死活確認を 6時間 → 15分程度へ縮め、通知先を決める（WEB-08）。

## 3. バックアップ・復旧

| 項目 | 現状（事実） |
|---|---|
| D1 | Time Travel のみ。**Free plan で 7日**（D-020）。独立した書き出しはない |
| DO（ルーム） | Cloudflare の保存に任せている。独自のバックアップなし |
| R2（品目の画像） | 独自のバックアップなし |
| 手順 | `quality-foundation/d1-recovery-runbook.md` は **draft・本番実行不可** |

**目標（案）:** RPO（失ってよい期間）24時間、RTO（戻すまで）4時間。日次の書き出しを別の場所へ置き、
復元の手順を一度リハーサルする。**今いちばん弱いところ**（7日を過ぎた事故・Cloudflare アカウントの事故に手が無い）。

## 4. 性能・容量

| 項目 | 現状（事実） | 根拠 |
|---|---|---|
| 1回の本文 | 入口で経路ごとに上限（`bodyLimit.ts`・小さい経路は16KB（`MAX_SMALL_BODY_BYTES`））。JSON 1MB（`MAX_PAYLOAD_BYTES`）、設定 1.5MB（`MAX_CONFIG_BYTES`・全体 3MB（`MAX_CONFIG_TOTAL_BYTES`））、Push 購読 8KB（`MAX_PUSH_SUBSCRIPTION_BYTES`） | `constants.ts` |
| 画像 | 一覧用 64KB・詳細 700KB、アップロード 1MB まで | `worker/src/imageHandler.ts` |
| WebSocket | 1接続 2秒（`WS_RATE_WINDOW_MS`）に20通（`WS_RATE_MAX_MSG`）まで。id の付いた在庫の変更は別に100件（`WS_RATE_MAX_CHANGES`）まで | `constants.ts` |
| データの増え方 | よく使う店で1年に約 11MB | `data-model-design.md` |
| D1 の上限 | 設計書は 1つ 10GB（**Paid plan の値**）で計算している | `data-model-design.md` |

**要確認:** いまは Free plan（D-020）。Free の D1 の上限は Paid よりかなり小さい（公式で最新値を確認する）。
店が増える前に、plan と `data-model-design.md` の「分ける合図（5GB）」を揃える。

**目標（以前からの仕様・spec.md §2.2 から移した）:** 音声入力の遅延 500ms 未満、在庫の更新が他の端末に届くまで 1秒未満（WebSocket）。
**案（User 判断待ち）:** 初回表示（4G 回線）3秒以内。
今は計測していない。まず D-057 のエラー収集と同じ流れで、遅い操作を記録するところから。

## 5. セキュリティ

正本は [`security-review.md`](security-review.md)（実装済みの境界と残りの穴の台帳）。要点だけ:

- 認証: Bearer トークン（30日（`TOKEN_EXPIRY_MS`）・毎日入れ替え・古いものの再利用で一式を失効 → D-058）、PIN は PBKDF2
- 総当たり・濫用: ログイン 15分の窓、IP ごとのレート制限、登録の制限（SEC-005）
- 通信: CORS は fail-closed、CSP・`X-Frame-Options: DENY`（`app/public/_headers`）
- 店の境界: tenant 境界、WS の参加認可、ゲストに単価を渡さない
- 未決: bot 対策の要否（SEC-005）、2026-12-10 の照合は文書とコードの読み合わせだけ（test・remote probe は再実行していない）

**目標（案）:** 依存関係の自動監視（Dependabot か `npm audit` を CI に）を足す（standards-gap の D）。

## 6. プライバシー・保持期間

| データ | 保持 | 根拠 |
|---|---|---|
| 認証トークン | 30日（`TOKEN_EXPIRY_MS`・入れ替えのたびに延長） | `constants.ts` |
| アカウント削除 | 申請したらすぐ消す。匿名の受付の控えと店の墓標だけ 7日（`ACCOUNT_DELETION_RETENTION_MS`）残す | `quality-foundation/account-deletion-contract.md` |
| エラーの記録 | 30日。入力の中身・トークン・メールは送らない・伏せる | D-057 |
| ログイン試行の記録 | 判定に要る期間だけ（最長の窓） | `SECURITY_ATTEMPT_RETENTION_MS` |
| Workers Logs | 有効（`head_sampling_rate = 1`）。保持は Free plan で3日（プライバシーポリシーに記載）。セキュリティイベントは IP を伏せて出す（`securityLog.ts`）。閲覧担当は未決 | D-020・OPS-001 |

利用者への約束の正本は [`legal/privacy-policy.md`](legal/privacy-policy.md)。保持を変えたら同じタスクで直す。

## 7. 監視・障害対応

| 項目 | 現状（事実） |
|---|---|
| エラー | 画面とサーバーの例外を自前の Worker に集める（D-057）。毎日 `Ops report` が件数を issue に書き、新しいエラーの日はコメントで知らせる。中身は鍵付きの `GET /ops/errors` で運営と AI が読む（HARN-001） |
| ログ | Workers Logs、セキュリティイベントの構造化 log と masking（OPS-001） |
| 死活 | 6時間ごとの Health Check |
| 通知先 | **未決**（WEB-08） |
| 障害時の手順 | **なし**（連絡・判断・切り戻し） |

**目標（案）:** 1枚の障害対応手順（気付く → 影響を見る → 直前版へ戻す → 記録）。本番 Worker の切り戻し手順は未整備
（`production-backend.yml` は選んだ branch の内容を apply する。直前版へ戻す方法を決めて手順にする）。

## 8. 互換性・端末

| 項目 | 現状（事実） |
|---|---|
| 形 | スマホ向け Web アプリ（PWA）。ホーム画面に置ける |
| オフライン | 表示と操作は続けられ、戻ったらマージ（§1） |
| 画面と Worker の版 | 別々に出るので、古い画面が新しい Worker を呼んでも壊れないようにする。経路を消すのは呼ばない画面が出てから（D-069） |
| 端末（以前からの仕様） | iPhone SE2 以上で動く。タップ領域 44px 以上・最小フォント 13px（spec.md §2.2 から移した） |
| 対応ブラウザ | **明文化なし**。build の出力は `app/vite.config.mjs` の `build.target`（ES2020・Safari 14・Chrome 87 など。vite 5 の既定と同じ範囲）。PDF 取込は pdfjs-dist 6 系の **legacy build**（通常の build は Safari 18・Chrome 125 以上。legacy は新しい JS の機能を中で補うので、対応はおおむね 5 系のときと同じ。PDF の Worker は build で変換しないので、文法は Safari 16.4・Chrome 94 程度が要る） |

**目標（案）:** iOS Safari と Android Chrome の直近2版を対応とし、E2E は Chromium で代表させる。

## 9. アクセシビリティ

- 現状: 指で広げる拡大を許す（User 2026-12-14・UX-02・WCAG 1.4.4）。`index.html` の viewport は `width=device-width, initial-scale=1.0` だけ。
  ダブルタップの拡大は `style.css` の `touch-action: manipulation` で止める。iPhone が16px未満の入力欄に触れたときの自動の拡大は、
  iOS のときだけ起動時に `maximum-scale=1` を足して止める（`app/src/utils/iosInputZoom.ts`。iOS の Safari は指の拡大にはこれを使わない。Android の Chrome は触れても拡大しない）。
  axe（WCAG 2.1 A・AA）は週1の撮影で主要な11画面に回す（UX-01）。DoD は最小フォント 13px
- 目標（案）: WCAG 2.2 AA を目安にする（standards-gap の C・STD-001）

## 10. 保守性

| 項目 | 現状（事実） | 正本 |
|---|---|---|
| テスト | 関門は芯のテストと画面の最小確認だけ | [`standards/testing.md`](standards/testing.md)・D-069 |
| Cloudflare の書き方 | 公式のベストプラクティスから選んだ決まり | [`standards/cloudflare.md`](standards/cloudflare.md) |
| 完了条件 | 新機能・仕様変更の共通 DoD | [`feature-checklist.md`](feature-checklist.md) |
| 版 | push ごとに上げ、画面に版と commit を出す | AGENTS.md・D-026・D-065 |
| 静的解析 | ESLint（app・worker）。型検査・整形の自動化はなし | `app/eslint.config.mjs`・`worker/eslint.config.mjs` |

## User 判断待ち（一覧）

1. 可用性の目標（案: 月間 99.5%）と、死活確認の間隔・通知先
2. RPO 24時間・RTO 4時間と、日次の書き出しを作るか
3. D1 の plan（Free のままか）と容量の上限の揃え方
4. 初回表示の目標（案: 3秒）と、性能の計測を始めるか（音声 500ms・反映 1秒は以前からの仕様）
5. 対応ブラウザの範囲
6. アクセシビリティの基準と、拡大の禁止を外すか

決まったものは「現状」に移し、根拠を `decisions.md` に残す。
