import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createD1 } from './d1Harness.js'
import { deletionStatements } from '../src/accountDeletion.js'

// アカウント削除の漏れを検査で見つける（2026-12-10。契約の文書から7つの表が抜けていたのを人が見つけた反省）。
// 新しい表を足したら、次のどれかに入れないとここで落ちる:
//   1. 店のデータ → accountDeletion.ts の deletionStatements で消す（または匿名化する）
//   2. 店に結び付かない・残す理由がある → 下の KEEP に理由つきで足す
// どちらでも、docs/quality-foundation/account-deletion-contract.md の Data map に表の名前を書く。

const KEEP = {
  ip_attempts: 'IP ごとの試行の記録。店（アカウント）の鍵を持たない。窓を過ぎたら日次で消す',
  ledger_cursor: '記録の封を作る cron の進み具合（全体で1行）。店のデータを持たない',
  account_deletion_receipts: '削除の受付の控え（匿名）。期限で cleanupExpiredAccountDeletionRecords が消す',
  oauth_clients: 'AI のアプリが自分で登録した控え（名前と戻り先）。店の鍵を持たない。最後に使ってから30日で日次に消す',
  push_sent: '送った Push の控え。店の push_subscriptions の endpoint で消す（deletionStatements の中）',
}
const SYSTEM = /^(sqlite_|_cf_|d1_migrations$)/

const contractPath = fileURLToPath(new URL('../../docs/quality-foundation/account-deletion-contract.md', import.meta.url))
const tablesOf = (h) => h.rows("SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name).filter((n) => !SYSTEM.test(n))
const colsOf = (h, t) => h.rows(`PRAGMA table_info(${t})`)

// 型だけを見て1行作る（NOT NULL で既定の無い列を埋める）。主キーは呼ぶたびに変える
let seq = 0
function insertRow(h, table, shopCode) {
  const cols = colsOf(h, table)
  const names = []
  const values = []
  for (const c of cols) {
    if (c.name === 'shop_code') { names.push(c.name); values.push(shopCode); continue }
    if (c.notnull === 0 && !c.pk) continue
    if (c.dflt_value != null && !c.pk) continue
    if (c.pk && /INT/i.test(c.type) && cols.filter((x) => x.pk).length === 1) continue // rowid
    seq += 1
    names.push(c.name)
    values.push(/INT|REAL|NUM/i.test(c.type) ? seq : `${table}-${c.name}-${seq}`)
  }
  h.sqlite.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...values)
}

describe('アカウント削除がすべての表を扱う', () => {
  it('すべての表が「消す」か「理由つきで残す」のどちらかに入っている', () => {
    const h = createD1()
    const src = readFileSync(fileURLToPath(new URL('../src/accountDeletion.ts', import.meta.url)), 'utf8')
    const missing = tablesOf(h).filter((t) => !KEEP[t] && !new RegExp(`(DELETE FROM|UPDATE)\\s+${t}\\b`).test(src))
    expect(missing, 'accountDeletion.ts で消すか、このテストの KEEP に理由を書く').toEqual([])
  })

  it('すべての表が削除の契約（account-deletion-contract.md）に載っている', () => {
    const h = createD1()
    const doc = readFileSync(contractPath, 'utf8')
    const missing = tablesOf(h).filter((t) => !doc.includes(`\`${t}\``))
    expect(missing, 'account-deletion-contract.md の Data map に表を書く').toEqual([])
  })

  it('店のデータを持つ表は、消す店の行が全部消え、別の店の行は残る', async () => {
    const h = createD1()
    h.sqlite.exec('PRAGMA foreign_keys = OFF') // 表ごとに独立した行を入れるため（消す順番の確かめは accountDeletion.test.js）
    const shopTables = tablesOf(h).filter((t) => colsOf(h, t).some((c) => c.name === 'shop_code'))
    for (const t of shopTables) {
      insertRow(h, t, 'GONE01')
      insertRow(h, t, 'KEEP01')
    }
    const now = '2026-12-10T00:00:00.000Z'
    // 本物の流れと同じく、先に「削除中」にする（markDeletionPending）。追記だけの表のトリガーは削除中の店だけ消すのを許す
    h.sqlite.prepare("UPDATE stores SET deletion_request_id = 'req-1', deletion_pending_at = ? WHERE shop_code = 'GONE01'").run(now)
    await h.db.batch(deletionStatements(h.db, 'GONE01', 'req-1', now, '2026-12-17T00:00:00.000Z'))

    const left = []
    for (const t of shopTables) {
      const gone = h.rows(`SELECT COUNT(*) AS n FROM ${t} WHERE shop_code = 'GONE01'`)[0].n
      const kept = h.rows(`SELECT COUNT(*) AS n FROM ${t} WHERE shop_code = 'KEEP01'`)[0].n
      if (t === 'stores') {
        // 店の行は消さずに匿名の墓標にする（同じ店舗コードを使い回さないため）
        const s = h.rows("SELECT store_name, pin_hash, deleted_at FROM stores WHERE shop_code = 'GONE01'")[0]
        expect(s.deleted_at).toBe(now)
        expect(s.pin_hash).toBeNull()
      } else if (gone !== 0) left.push(t)
      expect(kept, `${t}: 別の店の行まで消した`).toBe(1)
    }
    expect(left, '消す店の行が残った表').toEqual([])
  })
})
