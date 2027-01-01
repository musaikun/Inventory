// ── 辞書マッチング（音声/テキスト入力 → 品目候補）────────────────────────────
import { isRecord } from '../composables/configShape'

/** 品目の候補を探すときに読むもの（辞書・品目リストは設定から来るので、中は確かめて読む） */
export interface MatcherContext { dictionary?: unknown, order?: unknown, categories?: unknown, masterDict?: unknown, scope?: string }
const _strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

export function normalize(str: string): string {
  return str
    .normalize('NFKC')  // 半角カタカナ→全角カタカナ、全角英数→半角英数
    .toLowerCase()
    .replace(/\s/g, '')
    .replace(/[ァ-ヶ]/g, (c: string) => String.fromCharCode(c.charCodeAt(0) - 0x60))  // カタカナ→ひらがな
}

export function scoreMatch(nTarget: string, nInput: string): number {
  if (nTarget === nInput)              return 1000
  if (nTarget.startsWith(nInput))     return 500 + nInput.length
  if (nInput.startsWith(nTarget))     return 400 + nTarget.length
  if (nTarget.includes(nInput))       return 300 + nInput.length
  if (nInput.includes(nTarget))       return 200 + nTarget.length
  return 0
}

// 既存品目から「名前が似ているもの」を部分文字列一致で探す（新規追加時の重複警告用）。
// 完全一致は除外（それは別経路で「登録済み」エラーになる）。
export function findSimilarNames(name: string | null | undefined, order: readonly string[] = []): string[] {
  const n = (name ?? '').trim().toLowerCase()
  if (!n) return []
  return order.filter(item => {
    const i = item.toLowerCase()
    return i !== n && (i.includes(n) || n.includes(i))
  })
}

export function isSupplyItem(canonical: string, categories: unknown): boolean {
  const cat = isRecord(categories) ? categories[canonical] : null
  if (typeof cat !== 'string' || !cat) return false
  return cat.includes('資材') || cat.includes('備品') || cat.includes('その他')
}

/**
 * 入力文字列から品目候補をスコア順に返す。
 * @param {string} name 検索語
 * @param {object} ctx { dictionary, order, categories, masterDict, scope }
 *   - dictionary: { alias: canonical } エイリアス辞書（CSV定義 + 自動学習）
 *   - order:      正式品目名のリスト
 *   - categories: { canonical: category } カテゴリマップ
 *   - masterDict: { keyword: canonical[] } マスター辞書（1キーワード→複数品目）
 *   - scope:      'all' | 'food' | 'supply'
 */
/** 点の高い方を残す */
const _keep = (seen: Map<string, number>, canonical: string, score: number): void => {
  if (score > 0 && score > (seen.get(canonical) ?? 0)) seen.set(canonical, score)
}

/** ① 辞書エイリアスとのマッチ */
function _byAlias(seen: Map<string, number>, dictionary: unknown, nInput: string): void {
  for (const [alias, canonical] of Object.entries(isRecord(dictionary) ? dictionary : {})) {
    if (typeof canonical === 'string') _keep(seen, canonical, scoreMatch(normalize(alias), nInput))
  }
}

/** ② 正式品目名そのものともマッチ（"コーヒー豆" → "コーヒー豆 ブラジル..." を拾う）。エイリアス経由より若干低いスコアで登録（エイリアスを優先） */
function _byName(seen: Map<string, number>, names: readonly string[], nInput: string): void {
  for (const canonical of names) {
    const score = scoreMatch(normalize(canonical), nInput)
    _keep(seen, canonical, score > 0 ? Math.max(score - 50, 1) : 0)
  }
}

/** ③ マスター辞書（1キーワード→複数品目） */
function _byMaster(seen: Map<string, number>, masterDict: unknown, names: readonly string[], nInput: string): void {
  for (const [keyword, canonicals] of Object.entries(isRecord(masterDict) ? masterDict : {})) {
    const score = scoreMatch(normalize(keyword), nInput)
    if (score <= 0) continue
    for (const canonical of _strings(canonicals)) if (names.includes(canonical)) _keep(seen, canonical, score)
  }
}

export function findCandidates(name: string | null | undefined, { dictionary = {}, order = [], categories = {}, masterDict = {}, scope = 'all' }: MatcherContext = {}): string[] {
  if (!name) return []
  const nInput = normalize(name)
  const seen   = new Map<string, number>()
  const names = _strings(order)

  _byAlias(seen, dictionary, nInput)
  _byName(seen, names, nInput)
  _byMaster(seen, masterDict, names, nInput)

  let results = [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c)

  if (scope === 'food') {
    results = results.filter(c => !isSupplyItem(c, categories))
  } else if (scope === 'supply') {
    results = results.filter(c => isSupplyItem(c, categories))
  }

  return results
}
