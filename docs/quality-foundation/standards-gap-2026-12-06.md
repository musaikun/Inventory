---
summary: 開発基準の過不足の監査（2026-12-06 時点の記録）
status: 記録
---

# 開発基準の整備 — 現状確認と過不足（フェーズ0）

| Field | Value |
|---|---|
| 種別 | dated audit（作成時点の証拠。現在仕様へ上書きしない） |
| 基準 | `develop@8d497eb6`（App 0.272.8・migration 0049）／ 2026-12-06 |
| 担当 | Claude Code（User依頼: 「何を追加するべきか、何が足りないか、何がいらないか」） |
| 変更 | この文書・task-list・session記録のみ。アプリ・設定・AI設定ファイルは変更していない |
| 採否 | 本文の「提案」はすべて User 判断待ち。合意済みではない |

## 0. 前提の訂正

最初の意見（会話内）は、worktree が `main@7d15e904`（App 0.66・2026-09-19 で停止。D-045 で不使用）を
指していたため、**1,295 commit 古い状態**を見て書いていた。本調査は `origin/develop` を基準にやり直した。

最初の意見のうち、develop では成り立たない点:

| 最初の意見 | develop の実態 |
|---|---|
| CLAUDE.md と AGENTS.md が重複 | D-029 で AGENTS.md に一本化済み。CLAUDE.md は差分だけ |
| 必要な資料だけ読む仕組みが要る | AGENTS.md の「段階1〜3」と作業別の表が既にある。**新しい仕組みは不要、表に行を足すだけでよい** |
| 共有基盤が 7 月で止まっている | task-list は 2026-12-05、sessions は 190 件。止まっているのは一部の現行仕様の照合（§3-F） |
| TEST-001 の既知失敗 | 2026-07-26 に完了済み |
| Play Billing を先に決めるべき | D-021・D-027 で A1（Play・Stripe）は保留。**今は不要**。A1 着手時の前提条件として残すだけ |

## 1. 既にあるもの（基準として使える資産）

| 領域 | 既存の文書・仕組み | 性質 |
|---|---|---|
| 新機能の完了条件 | `docs/feature-checklist.md`（9 分野・事故駆動で育てる） | 規範（DoD） |
| セキュリティ | `docs/security-review.md`（実装済み境界と gap 台帳） | 台帳 |
| リリース可否 | `quality-foundation/web-release-readiness.md`（WEB-01〜10） | ゲート |
| 品質採点 | `quality-foundation/quality-scorecard.md`（Play 向け・2者独立採点） | ゲート |
| 同期・API・DB | `sync-spec.md`・`api-design.md`・`db-design-v2.md`・`data-model-design.md`・migration | 仕様 |
| 復旧 | `quality-foundation/d1-recovery-runbook.md`（draft・本番実行不可と明記） | 手順 |
| CI/CD | `ci-cd.md`・workflow 5本（ci / develop-preview / production-backend / health-check / pro-review） | 自動化 |
| 作業規則 | `AGENTS.md`・`working-agreement.md`・version 規則（D-065） | 規範 |
| 判断 | `decisions.md`（D-001〜D-068） | 記録 |
| テスト | App 266・Worker 38 の test file、E2E（画面 17 spec ＋ core 13 spec、Miniflare） | 自動化 |
| 実装済みの主な防御 | PBKDF2 PIN、token の日次入れ替え（D-058）、CORS fail-closed、CSP、tenant 境界、WS join 認可、rate limit、変更の追記記録（D-054）、記録の封（D-063）、自前のエラー収集（D-057） | コード |

**評価**: 「何を作ったか」「どこに gap があるか」の台帳とゲートは個人開発としてかなり厚い。
欠けているのは次の3つ。

1. **書くときに守る規範（how）**。確立したパターン（requestId による再送、`db.batch` による原子化、
   fail-closed の判断、migration の切替境界など）が、`tasks/DATA-001.md`（1,216 行）などの作業記録に
   埋もれていて、次の実装者が参照できる形になっていない。
2. **規範の自動強制**。DoD の数値ルールが守られていない（§3-C）。
3. **外部の公式基準との対応と出典管理**。Cloudflare の根拠が各文書に散在し、確認日の台帳がない。

## 2. いちばん大きいリスク（基準づくりより先に扱うべきもの）

> **訂正（2026-12-06・User 回答と GitHub Actions の実行履歴で確認）**: 初版のここには
> 「本番 D1 は 0018 のまま」と書いたが誤り。根拠にした `web-release-readiness.md` と task-list の記述が
> 古かっただけで、`production-backend.yml` は 2026-11-28 以降 10 回以上手動実行されている（直近30回で成功26）。
> また User は **develop を本番として扱っている**（develop の Pages ＝ 利用者が使う画面。default branch も develop）。

### 2-1. いま本番で画面とサーバーの版がずれている（申し送りが壊れている）

| 対象 | 本番に出ている版 | 確認方法 |
|---|---|---|
| Worker・D1 | `8d497eb6`（v0.272.8・migration 0049 まで） | `production-backend.yml` 2026-12-05 15:43 UTC 成功 |
| 画面（develop Pages） | `dd50ca2c`（v0.270.3） | `develop-preview.yml` の最後の成功が 2026-12-05 08:19 UTC |

- 本番の画面 v0.270.3 は、まだ **申し送り** の画面を持ち、`/store/:code/handoffs` を呼ぶ
  （`dd50ca2c:app/src/composables/useStore.js:836-844`）。本番 Worker は v0.271.0 でその経路を消し、
  v0.272.8（0049）で table も消した。**本番の申し送りは今、読めず・書けない状態**
  （読み込みは `.catch(() => null)` で空になり、書き込みは失敗する）。
- 原因は次の 2-2。画面の deploy だけが止まり、Worker・D1 は先へ進んだ。

### 2-2. 不安定なテストが本番の画面 deploy を止めている

- `develop-preview.yml` の直近 15 回: **失敗 8・取消 5・成功 2**。
- 最新（`8d497eb6`）の失敗は E2E `back-button.spec.js:60`「再読み込みは開いていた画面のまま」（retry でも失敗）。
- `production-backend.yml` の 2026-12-06 00:38 の失敗は App test `useConfig.size.test.js` の 5 秒 timeout。
  この調査の手元実行でも同じ test が timeout した（§5）。
- develop が本番である以上、**develop の CI は本番の release gate そのもの**。そこが不安定だと
  「出したいものが出ない」「Worker と画面が別々に出てずれる」の両方が起きる。

### 2-2a. なぜ失敗が放置されたか（User の問い「変更が多すぎてテストが追いついていない？」）

`develop-preview.yml` の失敗 run を 2026-12-03 以降すべて開いて、失敗した test を数えた。

| 失敗した test | 回数・期間 | 原因の見立て |
|---|---|---|
| App `useConfig.size.test.js`「取り込んだ後が保存できる量を超えるなら…」 | **15 回**（12-03 14:08 〜 12-05 09:24） | **追加された最初の run から失敗**（`ebe8b2bd` CAP-001 段1）。上限を超える数 MB のデータを実際に作るため、CI では 5 秒の timeout に掛かったり掛からなかったりする。挙動の変更ではなく test の作り方の問題 |
| E2E `back-button.spec.js:60`「再読み込みは開いていた画面のまま」 | 3 回連続（12-05 10:46 以降・retry でも失敗） | 画面の行き来の作り直し（`74aba21c` v0.272.0）で session が test を書き直し、手元では `5 passed`。CI では毎回失敗するので、環境（Linux・速さ）に依存するか本物の不具合。未調査 |
| Worker `configSplit.sqlite.test.js` | 3 回（12-03） | 同日中に直っている |
| App `JournalPage.test.js` | CI では未発生・手元で発生 | 期待値が「今日の日付」に依存する |

分かったこと:

- **挙動を変えたときに test を直すことは、各 session がやっている**。nav の作り直しでは E2E を書き換え、
  再読み込みの test を足している。「見直しをしていない」わけではない。
- 欠けているのは **push のあとに CI の結果を見ること**。`useConfig.size` は 3 日間で 15 回落ちたが、
  12 月の session 記録に一度も出てこない。AGENTS.md にも「push 後に CI を確かめる」「赤なら次を積まない」の
  決まりがない。
- 手元（Windows）では E2E core と docs 検査が動かず（§3-J）、session は関係する test だけを回して push する。
  **全体を確かめるのは CI だけなのに、その CI を誰も見ていない**。
- 量も効いている。commit は多い日で 1 日 32〜38 本。並行 session の push が重なり、前の run が取り消される
  （直近 40 回中 取消 9）。赤の上に次の変更が積まれ、どれが壊したのか分かりにくくなる。
- develop へは PR を通さず直接 push する（D-022）ので、CI が赤でも次の push を止めるものがない。
  `ci.yml`（develop 以外の branch と PR で動く）は既にあるが、develop の運用では使われていない。

提案（standards と AGENTS.md へ。User 承認後）:

1. **push したら CI の結果を確かめてから session を終える**。赤なら、新しい作業より先に直す（「赤の上に積まない」）
2. **不安定な test はその日のうちに直すか、task ID を付けて隔離する**。放置しない
3. test は時刻を固定する。大きいデータは上限値を差し替えて作らない
4. Worker・D1 の本番反映（`production-backend.yml`）は、同じ commit の画面の deploy が成功していることを前提にする
   （版ずれ §2-1 の再発防止）
5. 検討: develop ＝ 本番なら、作業は `claude/**` branch → `ci.yml` が通ってから develop へ、の形に戻すか（D-022 の見直し。速さとの兼ね合いで User 判断）

### 2-3. 文書が「develop は preview、本番は別」と書いている

- `AGENTS.md`・`ci-cd.md`・`web-release-readiness.md` は develop を「preview」、本番の画面を
  「自動 workflow なし・WEB-001 で判断」と書いている。実際の運用（develop ＝ 本番）と食い違う。
- AI は文書を読んで動くので、「preview だから壊れても本番に影響しない」と判断する危険がある。
  **Claude Code は develop へ確認なしで push できる（D-022）ため、push がそのまま利用者に届く**。
- 決めること: develop ＝ 本番を判断記録（D 番号）にし、AGENTS.md・ci-cd.md を合わせる。
  あわせて、画面と Worker を同じ版でそろえて出す順序と、旧画面との互換（経路・table を消すのは
  新しい画面が出たのを確かめてから）を運用基準にする。

## 3. 足りないもの（追加を勧めるもの）

優先度は「本番データとお客様への影響」を基準にした暫定。上ほど優先。

| # | 足りないもの | 根拠（確認した事実） | 推奨 | 種別 |
|---|---|---|---|---|
| K | テストの安定性（**最優先**） | §2-2。不安定な test が本番の画面 deploy を止め、版ずれの原因になった。手元でも `tokenRotation`・`JournalPage`（日付依存）・`useConfig.size`・`ledgerLifecycle` が回ごとに揺れる | 時刻は固定（fake timers）、timeout は負荷に合わせる、E2E は画面の状態で待つ。「不安定な test を見つけたら即タスク化」を standards に | コード（別タスク） |
| A | 本番反映の運用基準 | §2-1〜2-3。画面と Worker が別々に出て版がずれ、本番の機能が壊れた | develop ＝ 本番を前提に、画面と Worker の出す順序・版の一致確認・旧画面との互換・rollback を `ci-cd.md` に規範として追加 | 文書 |
| B | 静的解析 | ESLint / Prettier / 型検査の設定が app・worker・e2e のどこにもない。test を除く JS・Vue 約 6.7 万行（型なし）。直近 v0.271〜0.272 は「使っていないコードの整理」に複数 session を使っている | ESLint ＋ `eslint-plugin-vue` の最小設定を CI へ（未使用変数・未定義参照・Vue 推奨）。型は JSDoc＋`checkJs` を将来検討 | コード（別タスク） |
| C | アクセシビリティ基準と自動検査 | `index.html` が `maximum-scale=1.0, user-scalable=no`（§3-1）。DoD は「最小フォント 13px」だが 9〜12px の指定が 481 箇所。文字はすべて px 指定（rem 0 件）。dialog 47 件に対し focus trap は数件。axe 等の自動検査なし | standards に WCAG 2.2 AA の適用範囲を明記し、E2E に axe を1本。viewport は §3-1 | 文書＋コード |
| D | 依存関係の自動監視 | Dependabot / Renovate なし。CI に `npm audit` なし。その結果、`posthog-js` 経由の `dompurify` high が記録されないまま入っている。Wrangler 3・`compatibility_date = 2025-01-01`・Vite 5（§5） | Dependabot（月1・グループ化）か CI の audit を追加。互換日は OPS-001 の残件 | 設定（別タスク） |
| F | 現行仕様の照合が2か月止まっている | `security-review.md`・`sync-spec.md`・`web-release-readiness.md`・`docs/README.md` の照合基準は 2026-10-02（App 0.129）。`security-review.md` は「Bearer token 30日」のままで、日次入れ替え（D-058）・記録の封（D-063）を載せていない。`web-release-readiness.md` は本番 D1 を 0018 と書いたまま | DOC-004 の続きとして security-review・ci-cd・web-release-readiness を先に再同期 | 文書（既存タスク） |
| E | 外部基準の出典台帳 | Cloudflare の根拠が `web-release-readiness.md`・`d1-recovery-runbook.md` に散在。確認日・版の一覧なし | `docs/standards/README.md` に「出典・版・確認日・次回見直し」の表を1つ | 文書 |
| G | 独立したバックアップ | 復旧手段は D1 Time Travel（Paid 30日）だけ。runbook は draft。定期 export の仕組みなし。製品の約束が「記録が消えない・書き換えられない」（D-043・D-063）であることと釣り合っていない | 週1の D1 export を R2 へ、復元訓練を年数回。まず runbook を本番実行可能に | 運用（別タスク） |
| H | 障害対応の手順 | alert の通知先が未決（WEB-08）。障害時の連絡・判断・切り戻しの文書なし。§2-1 の版ずれも利用者の報告がなければ気付けない | `ci-cd.md` か runbook に1ページ（検知→判断→切り戻し→記録）。health-check に「画面と Worker の版の一致」を足す案 | 文書＋設定 |
| J | 手元（Windows）で検証が回らない | `node scripts/check-docs-links.mjs` が Windows で `C:\C:\…`（日本語 path が %エンコードのまま）となり起動しない。`e2e npm run test:core` も Windows では起動 script を読めない（2026-12-05 の session 記録） | script の path 解決を `fileURLToPath` に。E2E は WSL か CI を正とすると明記 | コード（別タスク） |
| I | 書くときの規範（how） | §1 の 1。パターンが task 記録に埋もれている | 確立済みのパターンだけを抜き出して standards に（新ルールの発明はしない） | 文書 |

A1（Play・課金）着手時に必要になるもの（今は作らない）: Google Play の決済ポリシー、特定商取引法の表記と
最終確認画面、Stripe の webhook 冪等性。

### 3-1. ピンチ拡大（viewport）

- User の認識は「禁止していない」。実際は `app/index.html` が `maximum-scale=1.0, user-scalable=no`。
  この行は最初の commit（`73e00ad3` 2026-04-07）からあり、意図して決めた形跡はない。
- 端末で挙動が違う（一般的な挙動。この調査では実機で確かめていない）:
  - **iPhone（Safari・ホーム画面のアプリ）**: `user-scalable=no` を無視するので、ピンチで拡大できる。
    User が「禁止していない」と感じているのはこのためと思われる。
  - **Android（Chrome・ホーム画面のアプリ）**: 指定に従うので、ピンチで拡大できない。
- 「アプリのホーム画面は普通ピンチできない」という感覚は、ネイティブアプリとしては正しい。
  ただしネイティブアプリは、OS の「文字サイズ」設定で文字が大きくなる（iOS の Dynamic Type など）。
  Pantops は文字をすべて px で指定しているため、その設定がほぼ効かない。
  加えて 9〜12px の文字が多く、**Android では文字を大きくする手段がない**状態になっている。
- 誤操作の主な原因は「ダブルタップでの拡大」と「iPhone で 16px 未満の入力欄を押したときの自動拡大」で、
  ピンチ自体ではないことが多い。
- 提案（Pantops 独自の判断として standards に書く。実装は別タスク）:
  - ピンチは許す（`user-scalable=no` と `maximum-scale` を外す）
  - ダブルタップ拡大は止める（`touch-action: manipulation`）
  - 入力欄の文字は 16px 以上（iPhone の自動拡大を防ぐ）
  - 根拠: WCAG 2.2 SC 1.4.4（文字の拡大）。現場の明るさ・手袋・年齢層の幅を考えると拡大手段は必要

## 4. いらないもの・減らすもの

### 4-1. 最初のプロンプトの調査対象のうち、今は不要なもの

| 対象 | 理由 |
|---|---|
| TypeScript Handbook・Google TS Style Guide | 型なし方針。必要なのは JSDoc の範囲だけ |
| Stripe Documentation | D-021・D-027 で保留 |
| Grafana k6（負荷試験） | 店ごとに DO が分かれる構成で、現段階の負荷はごく小さい。10,000 店の前提は `data-model-design.md` の設計検討で足りる |
| IBM Carbon・Material・Apple HIG の通読 | 主軸は WCAG 2.2 とデジタル庁。端末の戻る等の慣習は D-064・D-066 で決定済み |
| Azure Architecture Center・SRE 本の通読 | 章指定で足りる（SLO・監視・ポストモーテム、マルチテナント、Retry・冪等性） |
| OpenAPI | 利用者は自前の App だけ。`api-design.md` で足りる。外部 API・企業連携の時点で再検討 |

### 4-2. 提案された文書構成のうち、作らない方がよいもの

| 提案 | 理由と代わり |
|---|---|
| `audits/`・`improvement-roadmap.md` | task-list と dated audit が既にある。三重管理になる |
| `operations/deployment.md` | `ci-cd.md` に統合する |
| `references/version-history.md` | decisions.md と git が担う |
| `standards/` の 9 分割 | 最初は 3 ファイル（§6-1）。必要になったら分ける |

### 4-3. 既存のうち、閉じる・履歴化する候補（削除は User 承認後）

| 対象 | 状態 | 提案 |
|---|---|---|
| CFG-001（古い hook/command の可搬化） | `.claude/` は repository で追跡されておらず、手元の `commands/` も空 | **閉じた（User 承認 2026-12-06）** |
| `quality-foundation/documentation-inventory.md` | 基準日 2026-07-25。索引の役割は `docs/README.md` に移っている | 履歴へ移すか、DOC-004 で再監査 |
| `quality-foundation/README.md` | `docs/README.md` と AGENTS.md と役割が重なる（最終更新 2026-10-02） | 短い案内だけ残す |
| `docs/proposals.md` の承認待ち | 60 件中 **56 件が ⬜（User 確認待ち）** | standards をここに積むと詰まりが悪化する。一括で棚卸しするか、期限を過ぎたら自動で「保留」に落とす運用を提案 |

## 5. 検証の実測（2026-12-06・`develop@8d497eb6`）

Windows 11・Node 22.14.0（CI は Node 24）。`npm ci` 後に実行。

| 対象 | command | 結果 |
|---|---|---|
| Worker | `cd worker && npm test` | 1回目 74 files / 866 passed・**1 failed**。App test と同時に回した2回目は 3 failed（`ledgerLifecycle` の 5 秒 timeout、`tokenRotation` 2件） |
| Worker（単独再実行） | `npx vitest run test/tokenRotation.sqlite.test.js`（×6） | 1回目「ログアウトは入れ替えた流れごと消す」が失敗、続く5回は 4 passed。**負荷・時刻に依存する不安定な test** |
| App | `cd app && npm test` | 1回目（Worker test と同時）266 files / 2295 passed・71 skipped・**5 failed（6 files）**。単独の2回目は 2369 passed・**2 failed**: `JournalPage.test.js`「上へ払うと次の日」（`'12月6日（日）今日' to contain '12月5日'`＝日付に依存）、`useConfig.size.test.js`（5 秒 timeout）。失敗する test が回ごとに変わる |
| App build | `cd app && npm run build` | 成功。`index` 1,248 kB（gzip 441 kB）、`pdf.worker` 1,244 kB、`xlsx` 500 kB、CSS 453 kB。chunk size 警告あり（PERF-001） |
| App 本番依存 | `npm audit --omit=dev` | **high 2件**: `pdfjs-dist` 5.6.205（既知・security-review で前提不成立として受容）、`dompurify` 3.4.16（`posthog-js` 経由・**新規**。release build では PostHog 無効だが依存としては同梱） |
| Worker 依存 | `npm audit` | 14件（moderate 3・high 11）。Worker は本番依存を持たず、すべて開発ツール（wrangler 3 系統・vitest） |
| 古い依存 | `npm outdated` | Vite 5.4（最新 8.4）、`@vitejs/plugin-vue` 5（6）、`vite-plugin-pwa` 1（2）、Vitest 4（5）、wrangler 3.114（4.171）、pdfjs 5.6（6.5） |
| CI の実績 | `gh run list` | `develop-preview.yml` 直近15回: 失敗8・取消5・成功2。`production-backend.yml` 直近30回: 成功26・失敗4 |
| docs リンク検査 | `node scripts/check-docs-links.mjs` | Windows で path 解決に失敗して起動せず（§3-J）。未確認 |

「全件成功」とは言えない状態。

## 6. 提案（User 判断）

### 6-1. standards の最小構成

```
docs/standards/
  README.md      位置づけ・既存違反の扱い・出典台帳（版・確認日・次回見直し）
  backend.md     API・認可・tenant・D1/migration・DO/WebSocket・ログ（ASVS 5.0 L2 の該当章に対応づけ）
  frontend.md    Vue・UI・アクセシビリティ（WCAG 2.2 AA の適用範囲）・性能
```

本番反映・障害対応・バックアップは `ci-cd.md` と runbook に統合する（新ファイルを作らない）。

共通の約束（README に書く）:

- **既存コードは遡って直さない**。standards は新規・変更部分に適用する。既存の違反は task-list に積むだけで、
  別作業の「ついで」に直さない。
- 優先順位は `docs/README.md` の「情報の優先順位」に standards を 4 番目（現行仕様と同列）として足す。
  standards は「どう作るか」だけを決め、「何を作るか」は決めない。
- 各ルールに「公式基準か、Pantops 独自の判断か」「なぜ必要か」「どう確かめるか（自動・手動）」を付ける。
- 新ルールは発明せず、まず確立済みのパターンと事故の教訓を書き出す。

AI の参照は AGENTS.md の段階2の表に 2 行足すだけにする（Worker・API・DB → `backend.md`、
画面 → `frontend.md`）。CLAUDE.md は変更不要。

### 6-2. 進める順番の提案

1. **すぐ**: 本番の版ずれを解消する（画面を v0.272.8 へ出す）。そのために止めている不安定な test を直す（§3-K）
2. develop ＝ 本番を判断記録にし、AGENTS.md・ci-cd.md・web-release-readiness.md を実態に合わせる（§2-3。AI 設定の変更なので User 承認後）
3. security-review の再同期（DOC-004 の続き）と standards README・出典台帳
4. backend.md（既存パターンの抽出と ASVS 5.0 L2 との照合）
5. frontend.md（WCAG 2.2 AA の照合、ピンチ拡大の方針、アクセシビリティ違反の task 化）
6. 自動強制の導入（ESLint・axe・依存監視）はコード変更なので、それぞれ別タスクで User 承認後

### 6-3. User の回答（2026-12-06）と残りの確認

| 質問 | 回答・状態 |
|---|---|
| 本番への反映状況 | develop を本番として扱っている（default branch も develop）。Actions の履歴で Worker・D1 は v0.272.8 まで反映済みと確認。画面は v0.270.3 で止まっている（§2-1） |
| preview が本番 Worker を見る構成 | 意図どおり（develop ＝ 本番のため）。文書の表現を合わせる（§2-3） |
| CFG-001 | 閉じてよい → 閉じた |
| ピンチ拡大 | 「禁止していない」認識・「アプリのホームは普通ピンチしない」という感覚。実際は Android で禁止になっている（§3-1）。方針は未決 |
| standards の最小構成（§6-1） | 未回答 |
| テストの方針（User「芯をつくテストにして、機能が確定するまで画面に基づいたテストは廃止」） | 採用（「この方針で進める」）→ D-069・[テストの基準](../standards/testing.md)。下の §7 で実装 |

## 7. 実装したこと（2026-12-06・D-069）

§2-1・§2-2・§2-2a への対処。アプリの機能・DB・本番環境は変えていない（CI・テスト・docs だけ）。

| 何を | どこ | 効果 |
|---|---|---|
| 関門を芯のテスト＋画面の最小確認に絞る | `app` `npm run test:gate`（components・App.* を除く）、`e2e` `npm run test:gate`（core＋`smoke.spec.js` 2本） | 画面の細部のテストで本番の画面の deploy が止まらない |
| 画面のテストは関門の外で回す | `ci.yml`・`develop-preview.yml` の `ui-tests` job（`continue-on-error`） | 落ちても止めないが、summary と warning に出る。落ちは TEST-003 |
| 画面と Worker の経路を突き合わせる | `scripts/check-api-contract.mjs`、`worker/test/apiContract.test.js` | `--app-ref dd50ca2c`（いまの本番の画面）で申し送りの3経路が欠けていると検出できる |
| Worker を出す前に、本番の画面が呼ぶ経路を確かめる | `production-backend.yml`（preflight・apply とも） | §2-1 の版ずれを Worker 側から起こさない |
| 画面を出す前に、本番の Worker にある経路を確かめる | `develop-preview.yml` | 逆向きの版ずれも止める。apply の記録が無いうちは warning で通す |
| Worker を出したら同じ commit の画面を続けて出す | `production-backend.yml` の最後の step | 片方だけ出た状態を短くする |
| 重いテストを小さく | `useConfig.size.test.js` から3万行の取込を外し `useConfig.sizeGuard.test.js` へ（上限を差し替え・0.9秒）。`useConfig.bulk.test.js` を600→60品目（8.3秒→0.6秒） | 12月に15回落ちた timeout と、同じ型の予備軍を除く。どちらも壊した版で落ちることを確認済み |
| docs検査を Windows で動かす | `scripts/check-docs-links.mjs`（path の解決・CRLF） | §3-J の一部 |

注意: いまの本番の画面（`dd50ca2c`）は申し送りを呼ぶので、画面が更新されるまで Production Backend は突き合わせで止まる（意図どおり）。
次の develop push が新しい関門を通れば画面が出て、版ずれが解消する。smoke と workflow の変更は手元（Windows）で動かせず、CI で確かめる。

AGENTS.md（AI 設定）へは User 承認（2026-12-06）のうえ反映した。
