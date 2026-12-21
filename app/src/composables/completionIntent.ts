// 結果が確認できていない完了要求（intent）を端末に残す（useSession の完了処理が使う）。
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { isRecord } from './configShape'

/**
 * 結果が確認できていない完了要求。**端末へ永続化する。**
 *
 * メモリだけに置くと、応答喪失のあとに再読込した端末は「ただの進行中セッション」として
 * 復帰する。そこから完了し直すと body が組み立て直され（`auditLog` が1件増えているだけでも）、
 * server の fingerprint と一致せず `409 completion_intent_conflict` で
 * **二度と確定できない**。結果不明と送信済み body をセットで残し、復帰後は同じ body を送る。
 *
 * 形: `{ v, sessionId, shopCode, type, body, phase, at, result? }`
 */
export interface CompletionIntent {
  v?: number; sessionId?: unknown; shopCode?: unknown; type?: unknown; body?: unknown
  phase?: string; at?: string; result?: unknown
}
let _intent: CompletionIntent | null = null

/** durable intent の schema version。形を変えたら上げる（読めない版は捨てる） */
export const INTENT_VERSION = 1

/** intent の段階。'sending' = 送信したが結果不明 / 'confirmed' = server は受理済み */
export const PHASE_SENDING   = 'sending'
export const PHASE_CONFIRMED = 'confirmed'

/** いま持っている intent（無ければ null） */
export function currentIntent(): CompletionIntent | null { return _intent }

/** 端末から読み直した intent をそのまま持つ（restore 用。端末へは書き直さない） */
export function adoptIntent(saved: CompletionIntent): void { _intent = saved }

/** 端末に残っている intent（無い・読めないときは null。壊れていれば投げる） */
export function readSavedIntent(): unknown {
  const raw = localStorage.getItem(STORAGE_KEYS.completionIntent)
  return raw ? JSON.parse(raw) : null
}

/**
 * intent を端末へ書く。**書けたかどうかを返す。**
 *
 * `body` を落とした marker へ切り下げない。marker だけを残して送信すると、
 * 送った内容が端末のどこにも無い状態で「結果不明」だけが残り、再送は
 * 組み立て直しになって `409 completion_intent_conflict` へ落ちる。
 * 書けないなら**そもそも送らない**（呼び出し側が完了APIを呼ばない）。
 */
export function writeIntent(intent: CompletionIntent): boolean {
  try {
    localStorage.setItem(STORAGE_KEYS.completionIntent, JSON.stringify(intent))
    _intent = intent
    return true
  } catch (e) {
    console.error('[useSession] completion intent not persisted:', (isRecord(e) ? e.name : undefined) ?? e)
    return false
  }
}

export function clearIntent(): void {
  _intent = null
  try { localStorage.removeItem(STORAGE_KEYS.completionIntent) } catch (_) { /* 次の起動で読み直す */ }
}
