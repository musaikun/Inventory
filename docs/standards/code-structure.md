---
summary: コードの形の決まり（ルートと入口は組み立てだけ・関数の大きさ・1ファイル1役目・新しいコードは TS）と、通ったところのリファクタリングの決まり（D-073）
status: 規範
covers:
  - scripts/health/lintWarnings.mjs
  - scripts/check-structure.mjs
  - scripts/js-baseline.json
reviewed: 2026-12-29
---

# コードの形の決まり

App.vue が 4,901 行になったのは、新しい機能をルートに書き足し続けたため（D-073）。
同じ作りに戻さないための決まりと、移行・分割で通ったところを直すときの決まり。今ある仕組みで守らせ、新しい道具は足さない。

## 決まり

| # | 決まり | 守らせ方 |
|---|---|---|
| 1 | **ルートと入口は組み立てだけ**。App.vue は起動・依存の組み立て・上の層の描画だけ。Worker の `index.ts`（と店の経路の表 `store*Routes.ts`）は経路を handler へ渡すだけ。新しい機能は新しい composable・component・handler に書き、そこへつなぐ | 大きいファイルは今の行数を超えられない・新しいファイルは500行まで（`node scripts/check-structure.mjs`・関門。`.ts` も数える）。feature-checklist |
| 2 | **関数の大きさ**: 1つの関数は 80 行まで・複雑さ 20 まで・入れ子 4 段まで・引数 5 個まで（目安） | 関門の lint がエラーにする（`shared/bugPatterns.mjs` の `sizeRules`。app・worker・shared の設定が読む。2026-12-29 に 0 件にして関門にした）。わざと外すところは理由を書いて `eslint-disable-next-line`。CODE-02 も同じ値で数える（`scripts/health/lintWarnings.mjs` の `SIZE_RULES`・基準値 `quality/lint-baseline.json` の `size`） |
| 3 | **1つのファイル・composable は1つの役目**。状態の持ち主は1つ。役目を一言で言えないファイルは分ける | レビュー。feature-checklist |
| 4 | **新しい製品コードは TypeScript**（strict） | 始めるのは TS-001 の段階0c から（→ [移行計画](../ts-migration-plan.md)）。型の検査（関門）は TS の中身を見る。app/src・worker/src・shared の新しい `.js`／`.mjs` と `<script lang="ts">` の無い新しい SFC は `check-structure.mjs`（関門）が止める（TS-001 の段階A が済んだ 2026-12-13 から）。今ある分は `scripts/js-baseline.json` に載せ、TS へ移したら `--update` で外す（足す更新はしない。どうしても JS で足すときは手で足し、理由を commit に書く）。test・`test-stubs/`・設定ファイル（`*.config.*`）は JS のまま |

決まり2の数値は 2026-12-12 の実測（app 111 件・worker 167 件。worker は `index.js` の経路の入れ子が 110 件）から選んだ。
今ある違反はすぐ直さない。通ったときに下の決まりで直し、減ったら基準値を下げる。

## 通ったところのリファクタリング

移行・分割・機能の追加で読んだところを、**必要なところだけ**読みやすく直す。全体を掃除する作業にはしない。

1. **commit を分ける**: 「移す」「直す」「型を付ける」を1つの commit に混ぜない。どれも動きを変えない
2. **直すのは、その作業で読んだ・移したところだけ**。遠くで見つけた問題は直さず、task-list か作業記録に1行で残す
3. **テストが守っているところだけ直す**。守っていなければ先にテストを足すか、直さない
4. 1回の直しは小さく（目安 200 行の差分まで）。消したもの・まとめたものを commit に書く

### 直すもの

- 使っていない関数・変数・import・古い分岐（呼ばれていないことを grep とテストで確かめてから消す）
- 同じことをする処理が2か所以上（1つにまとめる。`shared/`・`utils/` に既存の関数があればそれを使う）
- 長い関数・深い入れ子（早めに return する・小さい関数に分ける。決まり2が目安）
- 名前が中身と合わない（呼び出し元を全部直す）
- 数字や文字の決め打ちが2か所以上（定数にする。Worker は `constants.ts`）
- 状態の持ち主が2つある（片方にする）

### 直さないもの

- 動き・画面・文言・保存の形・通信の約束
- 書き方の好みだけの変更（並べ替え・空行・括弧の付け方）
- 新しい仕組みや道具の導入

### 確かめ方

「直す」commit も、ほかの変更と同じ関門を通す。画面に関わるときは `cd e2e && npm run shots` を見る（AGENTS.md「コミット前の検証」）。
