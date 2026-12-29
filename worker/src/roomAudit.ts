// ルーム（RoomDO）の操作ログ（変更履歴）と在庫の版、操作ログを D1 へ書く控え（REC-002）
import { MAX_AUDIT_LOG, AUDIT_CHUNK_SIZE } from './constants.js'
import { _now } from './workerUtils.js'
import { auditInsertStatements, auditRowFromEntry } from './auditStore.js'
import type { AuditRow } from './auditStore.js'
import { ownTable } from './ownTable.js'
import { getField, dotField } from './unknownField.js'

// 監査ログのチャンクキー。ゼロ埋めして key の昇順＝時系列順にする。
export const AUDIT_PREFIX = 'audit:'
// ログインしていないゲストの「名前 → 履歴の ID」（セッションごと。新規セッションで消す）
export const GUEST_ACTORS_KEY = 'guestActors'
// 操作ログを D1（session_audit）へ書く前の控え（REC-002）。書けたものから消す。
// ルームが消える（24時間の alarm・解散）前に書き切る。端末の送信（useAuditSync）は予備として残る（同じ id は重ならない）。
// 1件1キー（`d1o:` + 記録 id）。1つの配列に溜めると、D1 が長く落ちたとき DO の値の大きさの上限に当たり、
// 在庫の保存まで失敗する
const D1_OUTBOX_PREFIX = 'd1o:'
const D1_FLUSH_PER_BATCH = 200
// 在庫の版（SYNC-005）。在庫を変えるたびにルームが1つ進める。端末は「最後に見た版」と比べて、
// 切れている間に誰かが変えたかを判断する（端末の時計に頼らない）
export const REV_KEY = 'rev'

const _auditKey = (i: number): string => `${AUDIT_PREFIX}${String(i).padStart(6, '0')}`

/** 操作ログの1件。id・timestamp はルームが付け、ほかは呼ぶ側が決める（fields で上書きもできる） */
export type RoomAuditEntry = Record<string, unknown> & { id: unknown }

export class RoomAuditLog {
  private seq = 0
  private flushing: Promise<boolean> | null = null

  constructor(private readonly state: DurableObjectState, private readonly env: Env | undefined) {}

  // ── 監査ログ（変更履歴）のチャンク保存 ──────────────────────────────────
  //
  // 参加者別の重複カウントと品目ごとの履歴の正本なので、品目数を大きく上回る件数
  // （1品目を複数人が直す）を保持する。DO storage は1つの値が 128KiB 上限のため、
  // 全件を1キーへ書くと 500件前後で put が落ちて同期そのものが壊れる。
  // AUDIT_CHUNK_SIZE 件ずつ別キーへ分け、追記は**末尾チャンクだけ**を読み書きする。

  /** 全チャンクを連結して返す。旧形式（1キー `auditLog` に全件）が残っていれば先頭に置く */
  async read(): Promise<unknown[]> {
    const legacy = await this.state.storage.get('auditLog')
    const out: unknown[] = Array.isArray(legacy) ? [...legacy] : []
    const chunks = await this.state.storage.list({ prefix: AUDIT_PREFIX })
    for (const chunk of chunks.values()) if (Array.isArray(chunk)) out.push(...chunk)
    return out
  }

  /** 監査ログを1件追記して保存する（put まで済ませる）。id/timestamp は fields で上書き可 */
  async append(fields: Record<string, unknown>): Promise<RoomAuditEntry> {
    const entry: RoomAuditEntry = {
      // 同じミリ秒に重なっても D1 の主キー（店×id）で落ちないよう、乱数を長くとる（REC-002・以前は3文字）。
      // 頭の連番で、同じミリ秒の記録も入れた順に並ぶ（読むときは at → id の順）
      id:        `${Date.now()}-${(this.seq = (this.seq + 1) % 1296).toString(36).padStart(2, '0')}${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
      timestamp: Date.now(),
      ...fields,
    }

    const tail = await this.state.storage.list({ prefix: AUDIT_PREFIX, reverse: true, limit: 1 })
    let index = 0
    let chunk: unknown[] = []
    for (const [key, value] of tail) {
      index = Number(key.slice(AUDIT_PREFIX.length)) || 0
      chunk = Array.isArray(value) ? [...value] : []
    }

    // 旧形式が残っている状態での初回追記: チャンクへ移してから追記する
    if (tail.size === 0) {
      const legacy = await this.state.storage.get('auditLog')
      if (Array.isArray(legacy) && legacy.length > 0) {
        const puts: Record<string, unknown[]> = {}
        for (let i = 0; i * AUDIT_CHUNK_SIZE < legacy.length; i++) {
          puts[_auditKey(i)] = legacy.slice(i * AUDIT_CHUNK_SIZE, (i + 1) * AUDIT_CHUNK_SIZE)
        }
        await this.state.storage.put(puts)
        await this.state.storage.delete('auditLog')
        index = Object.keys(puts).length - 1
        chunk = [...(puts[_auditKey(index)] ?? [])]   // 直前に作ったキー（必ずある）
      }
    }

    if (chunk.length >= AUDIT_CHUNK_SIZE) { index += 1; chunk = [] }
    chunk.push(entry)
    await this.state.storage.put(_auditKey(index), chunk)
    await this.trim()
    await this.queue(entry)
    return entry
  }

  /** 在庫の版を1つ進めて返す */
  async nextRev(): Promise<number> {
    const rev = ((await this.state.storage.get<number>(REV_KEY)) ?? 0) + 1
    await this.state.storage.put(REV_KEY, rev)
    return rev
  }

  // ── 操作ログを D1 へ（REC-002）──────────────────────────────────────────────
  // 以前は D1 への記録を端末（ホスト）だけが代わりに送っていた。その端末が送る前に失われると、
  // ルームの記録は24時間で消えて戻らなかった。ルーム自身が書く（端末の送信は予備・ソロ用に残る）。
  private async queue(entry: RoomAuditEntry): Promise<void> {
    if (!this.env?.DB) return
    const sessionId = await this.state.storage.get('sessionId')
    if (!sessionId) return
    // 記録 id は時刻が頭なので、キーの順＝入れた順。控えに積めなくても入力は止めない（端末の送信が予備）
    try { await this.state.storage.put(`${D1_OUTBOX_PREFIX}${String(entry.id)}`, { sessionId, entry }) } catch (e) {
      console.error('[RoomDO] audit outbox put failed:', getField(e, 'message') ?? e)
    }
  }

  /** 溜まった操作ログを D1 へ書く。全部書けた（または書くものが無い）なら true */
  async flush(): Promise<boolean> {
    const db = this.env?.DB
    if (!db) return true
    if (this.flushing) return this.flushing
    this.flushing = (async () => {
      try {
        for (;;) {
          const box = await this.state.storage.list({ prefix: D1_OUTBOX_PREFIX, limit: D1_FLUSH_PER_BATCH })
          if (box.size === 0) { await this.state.storage.delete('d1Retry'); return true }
          const code = await this.state.storage.get('shopCode')
          if (!code) return false
          const part = [...box.values()]
          const now = _now()
          const bySession = new Map<unknown, AuditRow[]>()
          for (const item of part) {
            // 控えは { sessionId, entry }（queue が書く）。壊れた値は JS の分割代入と同じく投げる（下の catch で false）
            const sessionId = dotField(item, 'sessionId'), entry = dotField(item, 'entry')
            const row = auditRowFromEntry(entry, now)
            if (!row) continue
            const rows = bySession.get(sessionId) ?? []
            if (!bySession.has(sessionId)) bySession.set(sessionId, rows)
            rows.push(row)
          }
          const stmts: D1PreparedStatement[] = []
          for (const [sid, rows] of bySession) stmts.push(...auditInsertStatements(db, { code: String(code), sessionId: String(sid) }, rows, now, { requireSession: true }))
          if (stmts.length) await db.batch(stmts)
          // 書けたキーだけ消す（書いている間に足されたものは残る）
          await this.state.storage.delete([...box.keys()])
        }
      } catch (e) {
        console.error('[RoomDO] audit D1 write failed:', getField(e, 'message') ?? e)
        return false
      } finally {
        this.flushing = null
      }
    })()
    return this.flushing
  }

  /** 上限超過分は古いチャンクごと捨てる（件数単位で切るより読み書きが軽い） */
  private async trim(): Promise<void> {
    const maxChunks = Math.ceil(MAX_AUDIT_LOG / AUDIT_CHUNK_SIZE)
    const keys = [...(await this.state.storage.list({ prefix: AUDIT_PREFIX })).keys()]
    if (keys.length <= maxChunks) return
    await this.state.storage.delete(keys.slice(0, keys.length - maxChunks))
  }

  /** 新しいセッションの開始時に全消去する（前回の履歴を混ぜない） */
  async clear(): Promise<void> {
    const keys = [...(await this.state.storage.list({ prefix: AUDIT_PREFIX })).keys()]
    await this.state.storage.delete([...keys, 'auditLog'])
  }

  /** ログインしていない端末は actorId に端末 ID そのものを送ってくる（useDeviceId の actorId()） */
  async recordIdFor({ deviceId, deviceName, actorId }: { deviceId: string, deviceName: string, actorId?: string }): Promise<string> {
    if (actorId && actorId !== deviceId) return actorId
    const name = deviceName.trim()
    if (!name) return deviceId
    // 名前 → 端末 ID の表はこのルームだけが書く（下の put）
    const map = ownTable(await this.state.storage.get<Record<string, string>>(GUEST_ACTORS_KEY))
    if (map[name]) return map[name]
    map[name] = deviceId
    await this.state.storage.put(GUEST_ACTORS_KEY, map)
    return deviceId
  }
}
