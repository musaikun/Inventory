// 進行中セッションの形と、端末・サーバーから来たものの確かめ（useSession が使う）
import { isRecord } from './configShape'
import type { CompletionIntent } from './completionIntent'

/** いまの D1 セッション。id のほかは確かめない（読む側で絞る） */
export interface PendingSession { id: string; [k: string]: unknown }

/** 非同期処理の身元（captureLifecycle の token） */
export interface LifecycleToken { generation: number; shop: string; sessionId: string | null }

/** 書き込み・完了の結果 */
export interface SessionResult {
  ok: boolean; reason?: string; retryable?: boolean; unknown?: boolean; conflict?: boolean
  stale?: boolean; detail?: string | null; result?: unknown; completed?: boolean
}

/** services/sessionCompletion の戻り値（送る body） */
export interface CompletionRequest { type?: unknown; body?: unknown; snapshot?: unknown; [k: string]: unknown }

/** 投げられたものの記録用の短い形（code・message・そのもの） */
export function errInfo(err: unknown): unknown {
  return isRecord(err) ? (err.code ?? err.message ?? err) : err
}

/** `409 <code>` で返った失敗か */
export function is409(err: unknown, code: string): boolean {
  return isRecord(err) && err.status === 409 && err.code === code
}

/** 端末に残っていた進行中セッション。id が文字でなければ使わない */
export function asSession(v: unknown): PendingSession | null {
  return isRecord(v) && typeof v.id === 'string' ? { ...v, id: v.id } : null
}

/** 端末に残っていた intent。形が違えば使わない */
export function asIntent(v: unknown): CompletionIntent | null {
  return isRecord(v) ? v : null
}
