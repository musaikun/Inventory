---
summary: TS 移行計画（ts-migration-plan.md）への Claude からの提案（5周目・R-14）。番号・重要度・反映先・状態つき。まとめ役が原本へ取り込んだら状態を変える
status: 下書き
reviewed: 2026-12-12
---

# TS 移行計画への提案（TS-001 のレビュー・5周目）

対象: [`ts-migration-plan.md`](ts-migration-plan.md)（`develop@43e846b` の版。CDX-11〜17 を取り込んだ版）。
確かめた方法: その commit のファイルを読み、§3・§10・§17 の文と [`standards/code-structure.md`](standards/code-structure.md) を突き合わせた。
CDX-11・13 の事実（RoomDO の `JSON.stringify` 27 か所・useSync 26 か所、`apiDoc`・`bodyLimit` の2本のテストが `index.js` を文字で読む）は grep で合っていた。コードは変えていない。
3周目の R-13 は bb8938e で取り込み済み（結果は原本の §18）。番号は続きから振る。

## 使い方（まとめ役へ）

- 採否を決める。取り込んだら下の一覧と節の **状態** を `取り込み済み（<commit の短い SHA>）` に変える
- 取り込まないときは `見送り（理由1行）`。形を変えて取り込んだときは `取り込み済み（変更あり・<SHA>）`
- 原本の節番号は 43e846b の版。原本の節がずれたら、ここの「反映先」も同じ commit で直す
- 全件が `取り込み済み` か `見送り` になったら、このファイルは消す（git の履歴で読める）

## 一覧

| # | 重要度 | 反映先（原本の節） | 要点 | 状態 |
|---|---|---|---|---|
| R-14 | 中 | §17（AGENTS.md の文案2つ）・§3-4 | CDX-14 で決めた「Web Worker と shared だけの型検査」「段階A で切り出すファイルは JS の例外」が、段階0c で AGENTS.md に入れる文案に入っていない | 未反映 |

---

## R-14 段階0c で入れる文案が CDX-14 に追いついていない

- 重要度: 中
- 反映先: §17「AGENTS.md の技術スタック」「AGENTS.md のコミット前の検証」・§3-4
- 状態: 未反映

**問題**
- §3-4 は CDX-14 で、型の検査を4つに分けた: 画面（`vue-tsc`）・`app/src/workers/` の Web Worker（別の tsconfig・別の command）・Cloudflare Worker（`tsc`）・shared（App と Worker の両方から＋shared だけの設定）
- ところが §17「コミット前の検証」の文案は「App は `vue-tsc --noEmit`、Worker と shared は `wrangler types` の型で `tsc --noEmit`」のまま。Web Worker の command と shared だけの検査が無い。この文のまま AGENTS.md に入ると、agent は2つしか回さず、CDX-14 が防ぎたかった「どの command にも入らない場所」が手元の確認で残る
- §17「技術スタック」の文案は「新しい製品コードは `.ts`」とだけ書く。段階0c は段階A より前なので、この文が AGENTS.md に入った後の段階A で、「切り出すファイルは JS の例外」（§10-4・`code-structure.md` の決まり4）と食い違う
- `npm run typecheck` をどのフォルダで回すかも無い。shared には `package.json` が無い（§2）

**提案**
1. `typecheck` は4つの検査をまとめて回す1つの command にし、§17 の文案にその中身を4つ書く
2. どのフォルダで回すか（app と worker のそれぞれ、shared は worker から）を書く
3. §17「技術スタック」の文案に、段階A の例外を1文足す

**原本への文案（§17「AGENTS.md のコミット前の検証」を置き換える）**

> - TS を触ったら: `app/` と `worker/` で `npm run typecheck`。中身は4つで、どれも抜かない:
>   画面（`vue-tsc --noEmit`）・Web Worker（`app/src/workers/` の tsconfig）・Cloudflare Worker（`wrangler types` の型で `tsc --noEmit`）・shared だけの設定（worker から回す）。
>   ソースを改名するときは、検査・実行の設定・台帳・現行の文書が指すパスを同じ commit で直す

**原本への文案（§17「AGENTS.md の技術スタック」の1文目の後に足す）**

> ただし App.vue の分割（段階A）で切り出すファイルは JS のまま（段階A の後は `check-structure.mjs` が新しい `.js` を止める。→ `docs/standards/code-structure.md`）。
