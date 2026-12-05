# 非表示は品目整理だけ・棚卸の行は左右に払う（v0.268.0・D-067）

## User の依頼
- 非表示は品目整理（「並べ方」を改名）の専用ページだけで扱う。棚卸・在庫では「非表示候補」に残し、メニューに候補ありの印。ページで複数選択の非表示・復活
- 隠す・戻すは管理者、候補はだれでも（User 承認）。棚卸の中だけの非表示は廃止（User 承認）
- 棚卸中は機能の切り替えが無いので、行の左右スワイプを速さに使う: 右＝あとで数える、左＝0

## 変更
- `useConfig.js`: `config.hideCandidates`（品目名 → { by, at }）。`markHideCandidate`・`unmarkHideCandidates`・`hideCandidateCount`。隠すと候補から外す。改名・削除・統合・全削除に追従
- Worker `RoomDO.normalizeConfig` が `hideCandidates` を中継（無い古い端末の設定には載せない）。`configGuard` は権限なし（だれでも）
- `useRowSwipeActions.js`（新）＋ `InventoryTable.vue`: 棚卸の行の左右スワイプ（`swipeActions`）。左＝`swipe-zero`、右＝`swipe-later`。
  行の左スワイプ非表示・参加者の申請・非表示の確認ダイアログ・表の上の「非表示 N件」と管理シートを外した。`App.vue` の `onSwipeZero`（0 を入れる・監査・配信）
- 候補に挙げる場所: 棚卸の入力画面（`ConfirmModal` の参考の行）、品目の情報シート（`ItemStockSheet`。「非表示にする」を置き換え）、品目の点検（`ItemCheckPage`）
- `HideManagePage.vue`（新）: 候補｜非表示中（ModeTabs＋横に払う）、複数選択、在庫が残る品目は確認、取込で除外した行も非表示中の下に
- `HomeTop.vue`: 「並べ方」→「品目整理」（sort か item.edit で出す）。シートに「非表示」。印は「非表示候補 N」／「導線 N」／両方で「整理 N」
- `StockPage.vue`: 行の非表示スワイプと「非表示」の絞り込みを外した
- 残したもの: 振り分け（AxisAssignFocus）の中の非表示スワイプ（品目整理の中）、品目の削除の代わりの「非表示にする」（ItemFormModal）
- docs: decisions D-067、spec F-22・用語、test-cases U-22

## 検証
- `cd app && npx vitest run` 267 files / 2406 passed（古い非表示スワイプ・申請のテスト5ファイルを削除、HideManagePage・行スワイプ・候補のテストを追加）
- `cd worker && npx vitest run` 76 files / 877 passed（`npm ci` 後。webPush は依存が入っていなかっただけ）
- `cd app && npm run build` OK、`node scripts/check-docs-links.mjs` OK
- `cd e2e && npx playwright test --trace off` 54 passed＋直した `stock-ui.spec.js` 3 passed（新規 `hide-candidates.spec.js`）
- スクリーンショットで、払っている途中の帯（左＝青「離すと 0」・右＝橙「離すとあとで数える」）、品目整理の印・シート・非表示ページを確認

## 残件
- 参加者の非表示申請の受け側（App の承認バー・useSync・RoomDO の中継）は送る側が無くなり使われない。片付けは別タスク
- 品目・在庫のモードを横に払う（ぶつかる行スワイプは無くなった）、シートの中の前後送り — User の判断待ち
- 実機で払う手応え（決まる位置 90px か行幅の3割）を確かめる
