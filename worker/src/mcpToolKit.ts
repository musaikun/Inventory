// MCP の道具の共通の部品（道具の形・入力の確かめ方・名前のゆれの吸収）。道具の中身は mcpTools.ts・mcpItemTools.ts
import { spreadOf } from './unknownField.js'
import { jstDateKey } from '../../shared/dateKey.js'
import type { AiKeyCtx, AiScope } from './aiKeys.js'

export interface ToolCtx {
  env: Env
  ctx: ExecutionContext | undefined
  key: AiKeyCtx
  nowMs: number
}
/**
 * 入力が道具の決まりに合わない・今はできない（AI へ isError で返し、直して呼び直してもらう）。
 * next は AI が次にすること（何を直すか・何で確かめるか）。detail は直すための材料（選べる名前など）
 */
export class ToolInputError extends Error {
  next: string | undefined
  detail: Record<string, unknown> | undefined
  constructor(message: string, next?: string, detail?: Record<string, unknown>) {
    super(message)
    this.next = next
    this.detail = detail
  }
}

/**
 * 道具は使えるが、この呼び方には別の許可が要る（save_template で直すときの tasks.edit など）。
 * 入口が、道具そのものの許可が無いときと同じ追加の許可の求め（-32003・403）にする
 */
export class ToolScopeError extends Error {
  scope: AiScope
  constructor(scope: AiScope) {
    super(`この接続には「${scope}」の許可がありません`)
    this.scope = scope
  }
}

export interface ToolDef {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  /** 読むだけか（MCP の annotations。クライアントが確認の要否を決める材料） */
  readOnly: boolean
  /** 今あるものを書き換えうるか（MCP の destructiveHint。足すだけなら付けない。Claude の審査基準: 変える・消す道具は true） */
  destructive?: true
  /** 店の外（渡された URL など）へ取りに行くか（MCP の openWorldHint） */
  openWorld?: true
  scope: AiScope
  run: (c: ToolCtx, args: Record<string, unknown>) => Promise<unknown>
}

export const MAX_ROWS = 300
export const _obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? spreadOf(v) : {})
export const _str = (v: unknown): string => (typeof v === 'string' ? v : '')
export const _list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
/** 名前のゆれを吸収した比べ方（全角半角・大文字小文字・カタカナとひらがな） */
export const foldName = (s: unknown): string => String(s ?? '').normalize('NFKC').toLowerCase()
  .replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60)).replace(/\s+/g, '')
/** 改行・タブなどの制御文字があるか（allowNewline で改行とタブは許す）。正規表現の制御文字は lint が嫌うので文字の番号で見る */
export function hasControl(s: string, allowNewline = false): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (allowNewline && (c === 9 || c === 10)) continue
    if (c < 32 || c === 127) return true
  }
  return false
}
export const _money = (c: ToolCtx): boolean => c.key.scopes.includes('money')
export const _today = (c: ToolCtx): string => jstDateKey(c.nowMs)

export function _int(v: unknown, name: string, min: number, max: number, dflt: number): number {
  if (v === undefined || v === null) return dflt
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ToolInputError(`${name} は ${min}〜${max} の整数で指定してください（受け取った値: ${JSON.stringify(v)}）`, `${name} を直して呼び直す（省略すると ${dflt}）`)
  }
  return v
}
export function _date(v: unknown, name: string): string | null {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    throw new ToolInputError(`${name} は YYYY-MM-DD の形で指定してください（受け取った値: ${JSON.stringify(v)}）`, `${name} を 2026-12-15 のような形に直して呼び直す`)
  }
  return v
}
