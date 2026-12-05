# 端末の戻る: 受け皿はタップ1回に1枚（v0.270.3）

- User 報告: スタッフ → 人 → 戻る（一覧へ）→ 戻る でアプリが閉じる（v0.270.2 でも残る）
- 原因（推定）: Chrome は1回の操作で読み飛ばされずに積める履歴を1枚に限る。v0.270.2 は1タップで8枚積んでいたため、2〜8枚目の手前が読み飛ばし対象になり、1回目の戻るで一番下まで飛んで、そこで popstate の中で積んだ1枚が次の戻るで読み飛ばされた。Playwright の戻るは読み飛ばしを再現しない（論理は 人 → 一覧 → ホーム → 終了確認 で正しい）
- 変更: `App.vue` の `_topUpBackSentinels` を click・keydown の中で1枚だけ（250ms以内の2回目は積まない・12枚まで）。pointerup はやめた（同じタップの click と2枚になる）
- 検証: app vitest 269 / 2417 passed（App.pageBack: タップ1回で1枚・戻るでは積まない）、build OK、docs検査 OK、E2E 58 passed + `core/room-protocol` 1件が1回失敗→単独再実行で3件通過（UIを通らないWS約束のtest。今回の変更と無関係とみる）。`back-button.spec.js` に スタッフ → 人 を追加
- 残件: 実機の Android PWA で確認。まだ閉じるなら、Chrome の版と、閉じる直前の操作の並びを聞く
