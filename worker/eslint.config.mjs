// 関門の lint は「定義されていない名前を使っていない」（no-undef・User 2026-12-06）と、過去の不具合の型（CODE-03・製品のコードだけ。User 2026-12-11）を見る（docs/standards/testing.md）。
// App と同じく読む ../shared/ は、shared/eslint.config.mjs で見る（ESLint 10 は設定をファイルの場所から探す）
// .ts は typescript-eslint の parser で読む（TS-001 段階0b）。型情報を使う規則と推奨セットは入れない（§3-6）。
// no-undef が TS の型の名前を知らない名前と言わないよう、scope の解析に lib を渡す。
// Worker の実行環境の型（D1Database・DurableObjectState など）は worker-configuration.d.ts の一番外の宣言から .ts にだけ渡す（TS-001 段階2）
import { readFileSync } from 'node:fs'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { builtinRules } from 'eslint/use-at-your-own-risk'
import { bugPatterns, typeRules, recommendedRules, tsRecommendedRules, sizeRules } from '../shared/bugPatterns.mjs'

// worker-configuration.d.ts（wrangler types が作る）の一番外で宣言された名前。tsconfig.json と同じ型を no-undef にも見せる
const workerTypes = Object.fromEntries([...readFileSync(new URL('./worker-configuration.d.ts', import.meta.url), 'utf8')
  .matchAll(/^(?:export )?(?:declare )?(?:abstract )?(?:interface|class|type|const|let|var|function|namespace|enum) +([A-Za-z_$][\w$]*)/gm)]
  .map((m) => [m[1], 'readonly']))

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
  { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser, parserOptions: { lib: ['es2023', 'webworker'] }, globals: workerTypes } },
  { files: ['src/**/*.{js,ts}'], ignores: ['**/*.test.{js,ts}'], rules: bugPatterns },
  // 推奨の規則（ESLint 本体）と関数の大きさの4規則を製品のコードで止める（CODE-02 を 0 に保つ・User 2026-12-28・2026-12-29。app/eslint.config.mjs と同じ）
  { files: ['src/**/*.{js,ts}'], ignores: ['**/*.test.{js,ts}'], rules: { ...recommendedRules(builtinRules), ...sizeRules() } },
  { files: ['src/**/*.ts'], ignores: ['**/*.test.{js,ts}'], plugins: { '@typescript-eslint': tseslint.plugin }, rules: tsRecommendedRules() },
  // Cloudflare の決まり（docs/standards/cloudflare.md）: W9 乱数は crypto（Math.random を使わない）・W11 passThroughOnException を使わない
  { files: ['src/**/*.{js,ts}'], ignores: ['**/*.test.{js,ts}'], rules: { 'no-restricted-properties': ['error',
    { object: 'Math', property: 'random', message: 'Math.random は暗号として安全でない。crypto.randomUUID()・crypto.getRandomValues() を使う（W9）' },
    { property: 'passThroughOnException', message: '失敗を隠して開いたまま通す。try...catch と構造化した応答で扱う（W11）' },
  ] } },
  { files: ['src/**/*.ts'], ignores: ['**/*.test.{js,ts}'], plugins: { '@typescript-eslint': tseslint.plugin }, rules: typeRules },
  { files: ['test/**', '**/*.test.js'], languageOptions: { globals: { ...globals.vitest } } },
]
