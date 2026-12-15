# 2026-12-10 — DOC-006 ⑥: 残りの古い候補と project-status を照合

- version: 0.284.22 → **0.284.23**
- task: DOC-006（進行中）

- account-deletion-contract: Data map に、削除するのに載っていなかった表を足した（session_reopens・change_log・ledger_seals・client_errors・
  task_templates・store_config_items）。StoreFeedDO を閉じる処理も足した。全店共通の ledger_cursor は残すことを明記
- data-safety-audit（Codex 担当・鮮度だけ直した）: 「2026-12-10 現行差分」を足した。DO の操作履歴は 5,000件、token は毎日入れ替え、
  privacy に入った新しいデータ、本番は 0053 まで。表の audit と token の行、DS-05 を直した
- **見つけた食い違い（User 確認待ち）**: 公開中の privacy（`app/public/privacy.html` §6・`docs/legal/privacy-policy.md`）は「同期ルームのチャット・操作履歴 各最大200件」。
  コードは操作履歴 5,000件（2026-08-26 から）。文面は直していない
- pro-review-runbook: develop の push で自動追随することを前に出した。古い deploy の ID を消し、
  初期構築を Wrangler 4・0053 に、本番の適用を Production Backend に直した。「D1 は自動変更しない」の矛盾も消した
- legal（privacy・terms）: html との差はコメントだけ。`legalPages.test.js` 47件 OK → reviewed を更新
- project-status（344 → 50 行）: 短い概要に書き直した（何か・どこで使われているか・できること・User の判断待ち・方向）。
  消した文書を載せた地図、2026-08 の「次にやること」、版ごとの機能の歴史（git にある）を消した
- `status.mjs` の古い候補は 0件になった
- CI: 前の push（82085e81）の CI（branch）は E2E のブラウザを入れる step で apt が `Unable to locate package` になって落ちた（テストではない）。
  develop の関門は全部通った。re-run は権限が無く（403）できないので、この push の CI で確かめる
- docs/README.md も照合（status.mjs・先頭プロパティの説明、decisions の1件1ファイル、spec・api-design の旧 snapshot の記述）
- DOC-006 を完了にして task-list の行を消した。DOC-004 は残りを絞って P2 に（privacy の件数もここ）
- 次: privacy の操作履歴の件数を User に確認する。将来設計・保留の文書は、触るときに照合する
