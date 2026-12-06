# TEST-003 — 関門の外に出した画面のテストを、直すか消すか決める

- 状態の正本は [`../task-list.md`](../task-list.md)
- 起点: [D-069](../decisions.md#d-069--develop-を本番として扱い本番の関門は芯のテストと画面の最小確認にする)・[テストの基準](../../standards/testing.md)「関門の外に置くもの」
- 調査: [standards-gap-2026-12-06.md](../standards-gap-2026-12-06.md) §2-2・§2-2a

D-069 で、画面に基づくテストは `ui-tests` job（落ちても deploy を止めない）へ移した。
基準では「落ちたら放置しない。画面が変わったなら消す、変わっていないなら直す」と決めている。
2026-12-06 時点で分かっている落ちを次に並べる。1件ずつ、直すか消すかを決めて結果を書く。

| 対象 | 症状 | 見立て |
|---|---|---|
| `e2e/tests/back-button.spec.js:60` | CI だけで落ちる（develop-preview で3回） | 画面の状態でなく時間で待っている可能性。手元（Windows）では E2E が起動しない |
| `app/src/components/JournalPage.test.js` | 3本が日付で落ちる | 「今日」に依存。`vi.setSystemTime()` で固定する |
| `app/src/App.*.test.js` | 全体を回すと hook のタイムアウト | 負荷時だけ。単独では通る |
| `app/src/composables/useConfig.bulk.test.js` | 手元の全体実行で2本落ちる（単独・CIでは通る） | **直した**（2026-12-06・STD-001）: 600品目を1つずつ足す準備が重かった。60品目にして 8.3秒→0.6秒。1品目ごとに保存する版で落ちることを確認 |
| `worker/test/tokenRotation.sqlite.test.js` | まれに落ちる | 時刻依存の可能性 |

## 完了条件

- 上の各行に「直した（commit）」か「消した（理由）」が書かれている
- `ui-tests` job が develop で緑になる、または残る赤に task ID が付いている
