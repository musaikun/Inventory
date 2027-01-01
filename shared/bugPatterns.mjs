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

// 推奨の規則（ESLint 本体の recommended・vue の recommended）を関門で止める（CODE-02 の「関数の大きさ以外」を 0 に保つ・User 2026-12-28）。
// 数え方（scripts/health/lintWarnings.mjs）も同じ関数で選ぶ。関数の大きさの4規則（sizeRules）も 0 件にして関門で止める（2026-12-29）。
// 未使用: 使わない引数は _ で始める（interface に合わせる引数など）・残りを取り出すための分割代入の名前は数えない（どちらも typescript-eslint の推奨の書き方）
export const UNUSED_OPTIONS = { argsIgnorePattern: '^_', ignoreRestSiblings: true }
/** builtinRules は eslint/use-at-your-own-risk のもの（@eslint/js を入れないため本体から読む） */
export function recommendedRules(builtinRules, level = 'error') {
  const rules = Object.fromEntries([...builtinRules].filter(([, r]) => r.meta?.docs?.recommended).map(([k]) => [k, level]))
  return { ...rules, 'no-unused-vars': [level, UNUSED_OPTIONS] }
}
/** vue の recommended のうち、見た目だけ（meta.type が layout: 属性の改行・字下げ）でない規則 */
export function vueRecommendedRules(vue, level = 'error') {
  const keys = vue.configs['flat/recommended'].flatMap((c) => Object.keys(c.rules ?? {}))
  return Object.fromEntries(keys.filter((k) => vue.rules[k.replace(/^vue\//, '')]?.meta?.type !== 'layout').map((k) => [k, level]))
}
// .ts・<script lang="ts"> では本体の no-unused-vars（型の中の引数名を数える誤検知）と no-redeclare（関数の重ね書きを数える誤検知。
// 同じ名前の宣言は型の検査が止める）を切り、typescript-eslint の no-unused-vars で見る。plugin は '@typescript-eslint' の名前で登録する
/** 関数の大きさ（docs/standards/code-structure.md の決まり2）。値を変えたら文書も同じ commit で直す。lintWarnings.mjs の SIZE_RULES も同じもの */
export const sizeRules = (level = 'error') => ({
  'max-lines-per-function': [level, { max: 80, skipBlankLines: true, skipComments: true }],
  complexity: [level, 20],
  'max-depth': [level, 4],
  'max-params': [level, 5],
})
export const tsRecommendedRules = (level = 'error') => ({ 'no-unused-vars': 'off', 'no-redeclare': 'off', '@typescript-eslint/no-unused-vars': [level, UNUSED_OPTIONS] })
