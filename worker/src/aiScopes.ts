// AI に渡す道具のまとまり（AI 用の鍵・「許可する」で共通。aiKeys.ts・oauth.ts）
/** 鍵の道具のまとまり。read は常に入る */
export const AI_SCOPES = ['read', 'money', 'tasks.add', 'tasks.edit', 'items.add', 'stock.in', 'items.image'] as const
export type AiScope = typeof AI_SCOPES[number]

/** scopes の入力を、決まった名前だけの並びにする（read は必ず入れる） */
export function normalizeScopes(input: unknown): AiScope[] {
  const want = new Set(Array.isArray(input) ? input.filter((s): s is string => typeof s === 'string') : [])
  return AI_SCOPES.filter(s => s === 'read' || want.has(s))
}
