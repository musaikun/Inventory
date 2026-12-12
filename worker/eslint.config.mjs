// 関門の lint は「定義されていない名前を使っていない」（no-undef・User 2026-12-06）と、過去の不具合の型（CODE-03・製品のコードだけ。User 2026-12-11）を見る（docs/standards/testing.md）。
// App と同じく読む ../shared/ は、shared/eslint.config.mjs で見る（ESLint 10 は設定をファイルの場所から探す）
// .ts も対象（TS-001 段階0a）。TS の parser を入れるまでは、.ts は構文エラーで落ちる（黙って外れない）
import globals from 'globals'
import { bugPatterns } from '../shared/bugPatterns.mjs'

export default [
  { ignores: ['node_modules/**', '.wrangler/**', 'worker-configuration.d.ts'] },
  {
    files: ['**/*.{js,ts}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      // Workers の実行環境にある名前（WebSocketPair など）は globals に無いので足す
      globals: { ...globals.serviceworker, ...globals.node, WebSocketPair: 'readonly', WebSocketRequestResponsePair: 'readonly', HTMLRewriter: 'readonly' },
    },
    rules: { 'no-undef': 'error' },
  },
  { files: ['src/**/*.{js,ts}'], ignores: ['**/*.test.{js,ts}'], rules: bugPatterns },
  // Cloudflare の決まり（docs/standards/cloudflare.md）: W9 乱数は crypto（Math.random を使わない）・W11 passThroughOnException を使わない
  { files: ['src/**/*.{js,ts}'], ignores: ['**/*.test.{js,ts}'], rules: { 'no-restricted-properties': ['error',
    { object: 'Math', property: 'random', message: 'Math.random は暗号として安全でない。crypto.randomUUID()・crypto.getRandomValues() を使う（W9）' },
    { property: 'passThroughOnException', message: '失敗を隠して開いたまま通す。try...catch と構造化した応答で扱う（W11）' },
  ] } },
  { files: ['test/**', '**/*.test.js'], languageOptions: { globals: { ...globals.vitest } } },
]
