# 2026-12-06 — proposals.md と decisions.md を整理

- version: 0.272.14 → **0.272.15**

User: 「proposals.md と decisions.md も整理して」（前の記録 `remove-old-docs` の残件）。

- `proposals.md`（162K → 27K）: 決着していない8件だけ残した（データモデル4層、HACCP の QR、写真で入出庫、チェック表/HACCP、
  ログインの見直し、AI の入口、PDF.js 据え置き、品目マスタのバックアップ🕓）。✅採用・実装済み・置き換え済み・Rive（取り下げ）の約50件は消した
  - 使い方を「決着したら節を消す（中身は恒久docsへ移してから）」に変えた。他の文書の「proposals.md の YYYY-MM-DD エントリ」は git の履歴で読む
- `decisions.md`（88K → 81K）: ID と見出しは全部残した（コード・文書が D-0xx で参照）。置き換え・役目を終えた10件
  （D-002・003・006・007・008・013・023・024・025・060）の本文を1行に縮めた。決まりを「置き換えたら1行に縮める」に変えた
- 検証: `node scripts/check-docs-links.mjs` OK（docs だけの変更・build に影響なし）
- 残件: decisions.md の現行の判断（D-035〜069 の画面の細目など）をさらに短くするかは User 判断
