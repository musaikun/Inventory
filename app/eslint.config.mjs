// 関門の lint は「定義されていない名前を使っていない」（no-undef・User 2026-12-06）と、過去の不具合の型（CODE-03・製品のコードだけ。User 2026-12-11）を見る（docs/standards/testing.md）。
// 掃除で消した import の名前がまだ使われていると、画面は開けても押したときに止まる（TEST-003 の再読み込みの不具合）
// .ts と <script lang="ts"> は typescript-eslint の parser で読む（TS-001 段階0b）。型情報を使う規則と推奨セットは入れない（§3-6）。
// no-undef が TS の型の名前（RequestInit など）を知らない名前と言わないよう、scope の解析に lib を渡す
import vue from 'eslint-plugin-vue'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { builtinRules } from 'eslint/use-at-your-own-risk'
import { bugPatterns, typeRules, recommendedRules, vueRecommendedRules, tsRecommendedRules, sizeRules } from '../shared/bugPatterns.mjs'

const TS_LIB = ['es2023', 'dom', 'dom.iterable', 'webworker']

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
  // 読み込んでいない部品をテンプレートで使うと、何も出ないだけで型の検査も通る（2026-12-28 テンキーの1文字消すが空白になった）
  { files: ['src/**/*.vue'], rules: { 'vue/no-undef-components': 'error' } },
  // tsconfig.json・tsconfig.worker.json の lib と同じ
  { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser, parserOptions: { lib: TS_LIB } } },
  { files: ['**/*.vue'], languageOptions: { parserOptions: { parser: { ts: tseslint.parser, js: 'espree' }, lib: TS_LIB } } },
  { files: ['src/**/*.{js,vue,ts}'], ignores: ['**/*.test.{js,ts}', 'src/test-stubs/**'], rules: bugPatterns },
  // 推奨の規則（ESLint 本体・vue。見た目だけの規則は除く）を製品のコードで止める（CODE-02 を 0 に保つ・User 2026-12-28）。
  // 関数の大きさの4規則も止める（0 件にした・2026-12-29。code-structure.md の決まり2）。わざと外すところは理由を書いて eslint-disable-next-line
  { files: ['src/**/*.{js,vue,ts}'], ignores: ['**/*.test.{js,ts}', 'src/test-stubs/**'], rules: { ...recommendedRules(builtinRules), ...vueRecommendedRules(vue), ...sizeRules() } },
  { files: ['src/**/*.{vue,ts}'], ignores: ['**/*.test.{js,ts}', 'src/test-stubs/**'], plugins: { '@typescript-eslint': tseslint.plugin }, rules: tsRecommendedRules() },
  { files: ['src/**/*.{vue,ts}'], ignores: ['**/*.test.{js,ts}', 'src/test-stubs/**'], plugins: { '@typescript-eslint': tseslint.plugin }, rules: typeRules },
  { files: ['**/*.test.js', 'src/test-stubs/**', 'test/**'], languageOptions: { globals: { ...globals.vitest } } },
]
