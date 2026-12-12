// 関門の lint は「定義されていない名前を使っていない」（no-undef・User 2026-12-06）と、過去の不具合の型（CODE-03・製品のコードだけ。User 2026-12-11）を見る（docs/standards/testing.md）。
// 掃除で消した import の名前がまだ使われていると、画面は開けても押したときに止まる（TEST-003 の再読み込みの不具合）
// .ts も対象（TS-001 段階0a）。TS の parser を入れるまでは、.ts は構文エラーで落ちる（黙って外れない）
import vue from 'eslint-plugin-vue'
import globals from 'globals'
import { bugPatterns } from '../shared/bugPatterns.mjs'

export default [
  { ignores: ['dist/**', 'dev-dist/**', 'node_modules/**'] },
  // .vue を読めるようにするだけ。plugin の規則は使わない
  ...vue.configs['flat/base'],
  {
    files: ['**/*.{js,vue,ts}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node, ...globals.serviceworker, __APP_VERSION__: 'readonly', __BUILD_SHA__: 'readonly' },
    },
    rules: { 'no-undef': 'error' },
  },
  { files: ['src/**/*.{js,vue,ts}'], ignores: ['**/*.test.{js,ts}', 'src/test-stubs/**'], rules: bugPatterns },
  { files: ['**/*.test.js', 'src/test-stubs/**', 'test/**'], languageOptions: { globals: { ...globals.vitest } } },
]
