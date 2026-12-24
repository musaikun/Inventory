// 過去の不具合の型を lint で止める（CODE-03・docs/standards/testing.md）。app・worker・shared の eslint.config から読む。
// 製品のコードだけに当てる（テストは対象外）。足すときは docs/lessons.md の行と結び付ける
export const bugPatterns = {
  'no-restricted-syntax': ['error',
    {
      // UTC の日付になり、日本時間 0:00〜9:00 の記録が前日になる（lessons・app/src/utils/localDate.ts）。
      // どの暦の日付かを名前で選ぶ: localDateKey（端末のローカル）・utcDateKey・jstDateKey（shared/dateKey.ts）
      selector: "CallExpression[callee.property.name=/^(slice|substring|substr)$/][callee.object.type='CallExpression'][callee.object.callee.property.name='toISOString'][arguments.1.value=10]",
      message: 'toISOString().slice(0, 10) は UTC の日付。localDateKey・utcDateKey・jstDateKey（shared/dateKey.ts）から選ぶ（CODE-03）',
    },
    {
      selector: "CallExpression[callee.property.name='split'][callee.object.type='CallExpression'][callee.object.callee.property.name='toISOString'][arguments.0.value='T']",
      message: "toISOString().split('T') は UTC の日付。localDateKey・utcDateKey・jstDateKey（shared/dateKey.ts）から選ぶ（CODE-03）",
    },
  ],
}

// 型の書き換え（as・<T>x）と明示の any を止める（REF-001 の後・User 2026-12-24 → AGENTS.md の型の決まり・D-073）。
// .ts と <script lang="ts"> の製品のコードに当てる。as const は止めない（typescript-eslint の決まり）。
// 外からの値は unknown で受け、isRecord などの確かめる関数で絞る。plugin は各 eslint.config で '@typescript-eslint' の名前で登録する
export const typeRules = {
  '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
  '@typescript-eslint/no-explicit-any': 'error',
}
