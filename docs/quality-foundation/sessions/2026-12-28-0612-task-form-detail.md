# タスクの登録・編集と詳細の評価と直し

- version: 0.318.2
- task: UX-001

- User「次はタスクの登録と詳細をお願いします」。支障と直しは [UX-06・UX-07](../../ux/screens/UX-06-task-form.md)
- 一番重いもの: 編集のフォームが担当を「人」か「全員」でしか持たず、スタッフ一覧を取れないと担当が外れた。`whoOfTask`（`taskFormState.ts`）に1つにまとめ、`taskAssign.test.js` を関門側に置いた
- Worker は `templateHandler.ts` だけ（お気に入りの担当に「誰でも」「未定」を残す）。本番 Worker への反映は User の apply。無くても画面は動く
- 残り: 詳細の操作を畳むかの判断、実機での見え方
