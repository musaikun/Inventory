// 関門の lint（no-undef と過去の不具合の型 CODE-03・docs/standards/testing.md）。worker の `npm test` から `eslint ../shared` で読まれる。
// shared/ は App（ブラウザ）と Worker の両方で動くので、両方にある名前だけを許す。
// ESLint 10 は設定をファイルの場所から探すため、worker/ の設定では shared/ を見られない（ここに置く）
// .ts は typescript-eslint の parser で読む（TS-001 段階0b）。shared には node_modules が無いので、worker の依存から読む
import { createRequire } from 'node:module'
import { bugPatterns, typeRules, recommendedRules, tsRecommendedRules, sizeRules } from './bugPatterns.mjs'

const req = createRequire(new URL('../worker/package.json', import.meta.url))
const tseslint = req('typescript-eslint')
const { builtinRules } = req('eslint/use-at-your-own-risk')

const both = ['crypto', 'TextEncoder', 'TextDecoder', 'console', 'URL', 'globalThis', 'structuredClone', 'setTimeout', 'clearTimeout', 'atob', 'btoa', 'Intl']

export default [
  {
    files: ['**/*.{js,ts}'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: Object.fromEntries(both.map(n => [n, 'readonly'])) },
    rules: { 'no-undef': 'error' },
  },
  // lib は空（どちらの実行環境の型にも寄らない。tsconfig.json と同じ）。両方にある名前は上の both で許す
  { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser, parserOptions: { lib: ['es2023'] } } },
  // 日付の文字を作る関数だけは toISOString を切ってよい（ここが名前で選ばせる側）
  { files: ['**/*.{js,ts}'], ignores: ['**/*.test.{js,ts}', 'dateKey.{js,ts}'], rules: bugPatterns },
  { files: ['**/*.ts'], ignores: ['**/*.test.{js,ts}'], plugins: { '@typescript-eslint': tseslint.plugin }, rules: typeRules },
  // 推奨の規則（ESLint 本体）を止める（CODE-02 を 0 に保つ・User 2026-12-28。app/eslint.config.mjs と同じ）
  { files: ['**/*.{js,ts}'], ignores: ['**/*.test.{js,ts}', '*.mjs'], rules: { ...recommendedRules(builtinRules), ...sizeRules() } },
  { files: ['**/*.ts'], ignores: ['**/*.test.{js,ts}'], plugins: { '@typescript-eslint': tseslint.plugin }, rules: tsRecommendedRules() },
]
