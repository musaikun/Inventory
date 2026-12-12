---
summary: TS 移行計画（ts-migration-plan.md）への Claude からの提案7件。番号・重要度・反映先・状態つき。まとめ役が原本へ取り込んだら状態を変える
status: 下書き
reviewed: 2026-12-12
---

# TS 移行計画への提案（TS-001 のレビュー）

対象: [`ts-migration-plan.md`](ts-migration-plan.md)（`develop@22a2732` の版）。
確かめた方法: その commit のファイルを読み、CI の workflow・E2E・`scripts/`・`app/src` を grep で照らした。コードは変えていない。

## 使い方（まとめ役へ）

- 1件ずつ採否を決める。取り込んだら下の一覧と各節の **状態** を `取り込み済み（<commit の短い SHA>）` に変える
- 取り込まないときは `見送り（理由1行）`。形を変えて取り込んだときは `取り込み済み（変更あり・<SHA>）`
- 原本の節番号は 22a2732 の版。原本の節がずれたら、ここの「反映先」も同じ commit で直す
- 全件が `取り込み済み` か `見送り` になったら、このファイルは消す（git の履歴で読める）

## 一覧

| # | 重要度 | 反映先（原本の節） | 要点 | 状態 |
|---|---|---|---|---|
| R-1 | 高 | §7「毎回確かめること」・§11-6・§12-4・§12-6 | 関門が App.vue の分割を守っていない | 未反映 |
| R-2 | 高 | §3-8・§4-1・§13 | 切り出したファイルを JS と TS のどちらで書くかが決まっていない | 未反映 |
| R-3 | 中 | §5 段階0b・§6 | 動く場所ごとの tsconfig と、shared の置き場所が無い | 未反映 |
| R-4 | 中 | §5 段階0b | vue-tsc に要る型の宣言が無い | 未反映 |
| R-5 | 中 | §5 段階0a・§12-3 | 中身を文字で読む検査と `vi.mock` の試し方 | 未反映 |
| R-6 | 中 | §3-4・§5 段階0c・§8 | 型の検査が本番への緊急の修正を止める恐れ | 未反映 |
| R-7 | 低 | §3-2・§3-3 | strict だけでは拾えない所 | 未反映 |

---

## R-1 関門が App.vue の分割を守っていない

- 重要度: 高
- 反映先: §7「毎回確かめること」・§11-6・§12-4・§12-6
- 状態: 未反映

**問題**
- `develop-preview.yml` で、`npm run test:ui`（App.vue を直接試す `App.*.test.js` を含む）と画面の E2E は `UI tests (not a gate)` の job にあり、落ちても配信は止まらない
- 関門の E2E のうち `tests/core/` は Worker を直接呼ぶだけで画面を通らない（`core/client.js` の冒頭のとおり）。画面を通るのは `smoke.spec.js` の2本（起動・登録から棚卸の完了まで）だけ
- §7 の「毎回確かめること」は手で回す前提。§11-6 の「develop へ直接 push」と組むと、壊れた分割がそのまま利用者に届く（develop は本番 → D-069）
- §12-6 の問いの答え: 下書き・復旧・ルームの切り替えを画面で確かめる E2E は関門に**無い**。ただし `reconnect.spec.js`・`back-button.spec.js`・`stock-reopen.spec.js`・`same-day-stocktakes.spec.js` はすでにある（関門の外）

**提案**
1. 段階A の間は、`test:ui` を関門に入れる（`App.*.test.js` だけでもよい）。入れないなら、段階A は全回 branch → PR にする（§11-6 は Codex 案に寄せる）
2. 段階A の7（起動・認証の復元）と8（棚卸の流れ）の前に、上の既存の画面 E2E のうち該当するものを関門へ上げる。新しく書く前に、今あるものを使う

**原本への文案（§7 の「毎回確かめること」の後に足す）**

> - 段階A の間は `App.*.test.js` を関門に入れる（または段階A は全回 PR）。手で回すだけにしない
> - A7・A8 の前に、`reconnect`・`back-button`・`stock-reopen`・`same-day-stocktakes` の画面 E2E のうち、移す責務に当たるものを関門へ上げる

---

## R-2 切り出したファイルを JS と TS のどちらで書くかが決まっていない

- 重要度: 高
- 反映先: §3-8・§4-1・§13（AGENTS.md の文案）
- 状態: 未反映

**問題**
- §4-1 は「新しい製品コードは TS」、§3-8 は「App.vue は JS のまま分割」。App.vue から出した**新しいファイル**（composable・component）がどちらに当たるかが書かれていない
- §13 の AGENTS.md の文案を承認の時点で入れると、型の道具が入る段階0c より前に「新しいコードは TS」の決まりだけが先に立ち、守れない期間ができる

**提案**
1. 「App.vue から移したコードは、新しいファイルでも JS のまま。型は後の段階で付ける」と明記する（分けることと型を付けることを混ぜない、§3-8 の理由をそのまま使う）
2. AGENTS.md を直す時期を「段階0c の commit と同時」にする

**原本への文案（§3-8 の末尾に足す）**

> App.vue から切り出した新しいファイルも JS で書く（中身は移しただけのコードのため）。§4-1 の「新しい製品コードは TS」は、新しく書く機能に当てる。
> AGENTS.md の書き換え（§13）は、段階0c で最初の `.ts` を develop に入れる commit と同時に行う。

---

## R-3 動く場所ごとの tsconfig と、shared の置き場所が無い

- 重要度: 中
- 反映先: §5 段階0b・§6
- 状態: 未反映

**問題**
- 型の土台（`lib`・`types`）が違う場所が4つある: 画面（DOM）、Web Worker（`app/src/workers/`）、Cloudflare Worker（workers-types）、その両方から読む `shared/`。1つの tsconfig にまとめると、DOM の型が Worker 側で通ってしまうなどの見落としが出る
- `app/src/utils/spreadsheetWorkerClient.js` は `new URL('../workers/spreadsheetImport.worker.js', import.meta.url)` とファイル名を文字で持つ。改名するとここも直す必要があり、Vite の `.js` → `.ts` の読み替え（§4-3b）がこの形でも効くかは確かめていない
- `shared/` には `package.json` が無い（今の lint は worker の `node_modules` で `eslint ../shared` を回している）。typescript をどこから読み、`shared` の tsconfig をどこに置くかが決まっていない

**提案**
- 段階0b に「tsconfig を場所ごとに分ける（app・app の Web Worker・worker・shared。shared は app と worker の両方から `include` する）」と、「Web Worker の `new URL` を試行の対象に入れる」を足す
- §6 の表に `spreadsheetWorkerClient.js` の `new URL` を1行足す

---

## R-4 vue-tsc に要る型の宣言が無い

- 重要度: 中
- 反映先: §5 段階0b
- 状態: 未反映

**問題**
`vue-tsc --noEmit` を回すには次の宣言が要るが、計画に無い。
- `vite/client`（`import.meta.env.MODE`・`BASE_URL`）
- `virtual:pwa-register/vue`（`App.vue` が読む）
- `*.vue` の module 宣言
- `ImportMetaEnv` に `VITE_SYNC_WORKER_URL`・`VITE_POSTHOG_KEY`

**提案**
段階0b の中身に「型の宣言ファイル（`env.d.ts`）を足す」を1行足す。

---

## R-5 中身を文字で読む検査と `vi.mock` の試し方

- 重要度: 中
- 反映先: §5 段階0a・§12-3
- 状態: 未反映

**問題**
- §6 は拡張子とファイル名の問題を拾っているが、**中身を正規表現で読む**検査もある。`scripts/health/ledgers.mjs` は `RoomDO.js` の `case '…':` を、`check-docs-links.mjs`・`ledgers.mjs` は `index.js` の経路を文字で読む。型の注釈や `as const`、型引数つきの呼び出し（`fetchJson<T>('/x')`）が入ると取りこぼしうる
- テストは JS のまま（§3-7）で、`vi.mock('./foo.js')` のような path の指定が app と worker に約155か所ある。`foo.ts` に改名したとき、これが同じ module に当たるかは未確認

**提案**
- 段階0a の確かめ方に「TS の書き方を含む一時的な入力でも、経路・メッセージの種類・API 呼び出しを数え落とさないこと」を足す
- §12-3 の試行の対象に「`vi.mock` の `.js` の path が `.ts` に当たるか」を足す

---

## R-6 型の検査が本番への緊急の修正を止める恐れ

- 重要度: 中
- 反映先: §3-4・§5 段階0c・§8
- 状態: 未反映

**問題**
`wrangler types --check` は、wrangler の版や `compatibility_date` を上げると「生成した型が古い」と判定する。型の検査は develop の配信前の関門に入る（§3-5）ので、依存の更新と重なると、本番の不具合の修正が型の古さで止まる。

**提案**
- 生成した Worker の型の更新を DEP-001（依存の更新）の担当に含め、wrangler と `compatibility_date` を上げる commit で必ず作り直す、と §8 に書く
- 段階0c に「型の検査が修正と関係のない理由で落ちたときの手順（誰が・何を直すか）」を1行足す。関門は緩めない

---

## R-7 strict だけでは拾えない所

- 重要度: 低
- 反映先: §3-2・§3-3
- 状態: 未反映

**問題**
- 在庫・記録・設定は配列の添字やキーで引く所が多い。`strict` でも `arr[i]`・`map[key]` は `undefined` を含まない型になる
- §3-3 の「外からの入力は `unknown`」が、localStorage と D1 の JSON の列（設定・スナップショット）を含むかが書かれていない。どちらも古い版の形が残っている

**提案**
- 試行で `noUncheckedIndexedAccess` を有効にしたときのエラー数を測り、採否を決める（§12 に1行足す）
- §3-3 に「localStorage と D1 の JSON の列から読んだ値も外からの入力に含める」と足す
