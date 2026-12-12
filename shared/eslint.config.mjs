// 関門の lint（no-undef と過去の不具合の型 CODE-03・docs/standards/testing.md）。worker の `npm test` から `eslint ../shared` で読まれる。
// shared/ は App（ブラウザ）と Worker の両方で動くので、両方にある名前だけを許す。
// ESLint 10 は設定をファイルの場所から探すため、worker/ の設定では shared/ を見られない（ここに置く）
import { bugPatterns } from './bugPatterns.mjs'

const both = ['crypto', 'TextEncoder', 'TextDecoder', 'console', 'URL', 'globalThis', 'structuredClone', 'setTimeout', 'clearTimeout', 'atob', 'btoa', 'Intl']

export default [
  {
    files: ['**/*.{js,ts}'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: Object.fromEntries(both.map(n => [n, 'readonly'])) },
    rules: { 'no-undef': 'error' },
  },
  // 日付の文字を作る関数だけは toISOString を切ってよい（ここが名前で選ばせる側）
  { files: ['**/*.{js,ts}'], ignores: ['**/*.test.{js,ts}', 'dateKey.{js,ts}'], rules: bugPatterns },
]
