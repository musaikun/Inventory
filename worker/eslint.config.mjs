// 関門の lint は「定義されていない名前を使っていない」だけを見る（no-undef・User 2026-12-06・docs/standards/testing.md）。
// App と同じく読む ../shared/ は、shared/eslint.config.mjs で見る（ESLint 10 は設定をファイルの場所から探す）
import globals from 'globals'

export default [
  { ignores: ['node_modules/**', '.wrangler/**'] },
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      // Workers の実行環境にある名前（WebSocketPair など）は globals に無いので足す
      globals: { ...globals.serviceworker, ...globals.node, WebSocketPair: 'readonly', WebSocketRequestResponsePair: 'readonly', HTMLRewriter: 'readonly' },
    },
    rules: { 'no-undef': 'error' },
  },
  { files: ['test/**', '**/*.test.js'], languageOptions: { globals: { ...globals.vitest } } },
]
