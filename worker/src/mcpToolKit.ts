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
/** 入力が道具の決まりに合わない（AI へ isError で返し、直して呼び直してもらう） */
export class ToolInputError extends Error {}

export interface ToolDef {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  /** 読むだけか（MCP の annotations。クライアントが確認の要否を決める材料） */
  readOnly: boolean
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
export const _money = (c: ToolCtx): boolean => c.key.scopes.includes('money')
export const _today = (c: ToolCtx): string => jstDateKey(c.nowMs)

export function _int(v: unknown, name: string, min: number, max: number, dflt: number): number {
  if (v === undefined || v === null) return dflt
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new ToolInputError(`${name} は ${min}〜${max} の整数で指定してください`)
  return v
}
export function _date(v: unknown, name: string): string | null {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ToolInputError(`${name} は YYYY-MM-DD の形で指定してください`)
  return v
}
