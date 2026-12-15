# 帳票に「期末棚卸高」を出す（0.257.1）

## User の依頼
- freee を見て、帳票の明細は会計では使わないと分かった。会計に入れる「期末棚卸高」の1行を足す

## 変更
- `ReportsPage.vue`: 棚卸表・在庫受払表の上に「期末棚卸高」（月の最後の棚卸の金額の合計）、単価の無い品目数、数字をコピー。金額の権限がある人だけ
- spec F-21、E2E `reports.spec.js` に確認を追加

## 検証
- app vitest 全件 pass、build OK、docs検査 OK、E2E `reports.spec.js` 1 passed

## 残件
- なし
