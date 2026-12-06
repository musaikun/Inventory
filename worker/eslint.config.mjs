// 関門の lint は「定義されていない名前を使っていない」だけを見る（no-undef・User 2026-12-06・docs/standards/testing.md）。
// App と同じく読む ../shared/ もここで見る
import globals from 'globals'

export default [
  { basePath: '..', ignores: ['**/node_modules/**', '**/.wrangler/**'] },
  {
    basePath: '..',
    files: ['worker/**/*.js', 'shared/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      // Workers の実行環境にある名前（WebSocketPair など）は globals に無いので足す
      globals: { ...globals.serviceworker, ...globals.node, WebSocketPair: 'readonly', WebSocketRequestResponsePair: 'readonly', HTMLRewriter: 'readonly' },
    },
    rules: { 'no-undef': 'error' },
  },
  { basePath: '..', files: ['worker/test/**', '**/*.test.js'], languageOptions: { globals: { ...globals.vitest } } },
]
