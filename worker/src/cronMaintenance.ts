// 毎時の処理のうち、記録の掃除と整え（handleCron から呼ぶ。通知は pushHandler.ts）
import { cleanupExpiredTokens } from './tokenRotation.js'
import { cleanupErrors } from './errorLog.js'
import { backfillItemIds } from './itemIdBackfill.js'
import { cleanupExpiredAccountDeletionRecords } from './accountDeletion.js'
import { cleanupOAuth } from './oauth.js'
import { cleanupExpiredSecurityRecords } from './rateLimiter.js'
import { cleanupStaffRecords } from './staffHandler.js'
import { moveConfigSplit } from './storeHandler.js'
import { sealLedgers } from './ledgerSeal.js'
import { sealSessionAudits } from './auditSeal.js'
import { SENT_KEEP_DAYS } from './pushPlan.js'
import { getField } from './unknownField.js'

/** 期限の切れた記録を消す（1つが失敗しても次へ進む） */
export async function cleanupRecords(db: D1Database): Promise<void> {
  try {
    await cleanupExpiredAccountDeletionRecords(db)
  } catch (error) {
    console.error('[account-deletion] scheduled cleanup failed:', getField(error, 'message') ?? error)
  }
  try {
    await cleanupExpiredSecurityRecords(db)
  } catch (error) {
    console.error(JSON.stringify({
      event: 'security-record-cleanup-failed',
      error: getField(error, 'message') ?? String(error),
    }))
  }
  try {
    await cleanupStaffRecords(db)
  } catch (error) {
    console.warn('[staff] cleanup failed:', getField(error, 'message') ?? error)
  }
  try {
    await cleanupExpiredTokens(db)   // 期限の切れたログインのトークン（SEC-006。以前は残り続けていた）
  } catch (error) {
    console.warn('[token] cleanup failed:', getField(error, 'message') ?? error)
  }
  await cleanupOAuth(db)   // AI の「つなぐ」の切れた要求・トークンと、使われないアプリの登録（失敗は中で警告だけ・oauth.ts）
  try {
    await cleanupErrors(db)   // エラーの記録は30日（OBS-001）
  } catch (error) {
    console.warn('[errors] cleanup failed:', getField(error, 'message') ?? error)
  }
  try {
    await db.prepare('DELETE FROM push_sent WHERE sent_at < datetime(\'now\', ?)').bind(`-${SENT_KEEP_DAYS} days`).run()
  } catch (error) {
    console.warn('[push] sent-mark cleanup failed:', getField(error, 'message') ?? error)
  }
}

/** 記録を整える（品目の ID・設定の置き方・操作ログの指紋・記録の封。1つが失敗しても次へ進む） */
export async function maintainRecords(db: D1Database): Promise<void> {
  try {
    // 古い明細へ品目の ID を埋める（ITEM-001 I-3）。終わった後は部分 index を1回読むだけ
    const r = await backfillItemIds(db)
    if (r.updated) console.log(JSON.stringify({ event: 'item-id-backfill', stores: r.stores, updated: r.updated }))
  } catch (error) {
    console.warn('[item-id] backfill failed:', getField(error, 'message') ?? error)
  }
  try {
    // 設定の置き方（塊・品目ごとの行）を CONFIG_SPLIT へ少しずつそろえる（CAP-001 段2）
    const r = await moveConfigSplit(db)
    if (r.moved) console.log(JSON.stringify({ event: 'config-split-move', moved: r.moved }))
  } catch (error) {
    console.warn('[config] split move failed:', getField(error, 'message') ?? error)
  }
  try {
    // 完了した棚卸の操作ログの指紋を変更の記録へ（REC-004）。下の封で鎖に入る
    const r = await sealSessionAudits(db)
    if (r.sealed) console.log(JSON.stringify({ event: 'audit-seal', sealed: r.sealed }))
  } catch (error) {
    console.warn('[audit] seal failed:', getField(error, 'message') ?? error)
  }
  try {
    // 記録の封（REC-001）: 前回の続きから、店ごとに増えた変更の記録を封にする
    const r = await sealLedgers(db)
    if (r.rows) console.log(JSON.stringify({ event: 'ledger-seal', sealed: r.sealed, rows: r.rows }))
  } catch (error) {
    console.warn('[ledger] seal failed:', getField(error, 'message') ?? error)
  }
}
