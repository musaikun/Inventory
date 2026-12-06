// ログインのトークンの入れ替え（SEC-006）。全マイグレーションを当てた SQLite で通す
import { beforeEach, describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { handleRegister, handleLogout, verifyAuthToken } from '../src/authHandler.js'
import { rotateIfDue, rejectReusedToken, cleanupExpiredTokens } from '../src/tokenRotation.js'
import { TOKEN_ROTATE_MS, TOKEN_REUSE_GRACE_MS } from '../src/constants.js'

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
let sqlite, db
function makeDb() {
  sqlite = new DatabaseSync(':memory:')
  for (const f of readdirSync(migrationsDir).filter(n => n.endsWith('.sql')).sort()) sqlite.exec(readFileSync(join(migrationsDir, f), 'utf8'))
  const prepare = sql => {
    let v = []
    const st = {
      sql,
      bind(...a) { v = a; return st },
      async first() { return sqlite.prepare(sql).get(...v) ?? null },
      async all() { return { results: sqlite.prepare(sql).all(...v) } },
      async run() { const r = sqlite.prepare(sql).run(...v); return { success: true, meta: { changes: Number(r.changes) } } },
    }
    return st
  }
  return {
    prepare,
    async batch(list) {
      sqlite.exec('BEGIN')
      try { const out = []; for (const s of list) out.push(await s.run()); sqlite.exec('COMMIT'); return out } catch (e) { sqlite.exec('ROLLBACK'); throw e }
    },
  }
}
let token, code, DAY
beforeEach(async () => {
  db = makeDb()
  const r = await handleRegister(db, { storeName: '店', pin: '583920' })
  token = r.token; code = r.shopCode
  DAY = Date.now() + TOKEN_ROTATE_MS + 1000   // 発行した後の時刻から数える（読み込み時に決めると、遅いCIで1日に届かない）
})

describe('トークンの入れ替え', () => {
  it('発行から1日たつまでは入れ替えない', async () => {
    expect(await rotateIfDue(db, token)).toBeNull()
  })
  it('1日たったら新しいトークン。古いものは猶予の間だけ使え、その後に使われたら同じ流れを全部取り消す', async () => {
    const next = await rotateIfDue(db, token, DAY)
    expect(next).toMatch(/^[0-9a-f]{48}$/)
    expect(await verifyAuthToken(db, next)).toBe(code)
    // 同時に出ていた要求（猶予の間）は通る。入れ替えは1回だけ
    expect(await rejectReusedToken(db, token, DAY + 1000)).toBe(false)
    expect(await rotateIfDue(db, token, DAY + 1000)).toBeNull()
    // 猶予の後に古いものが使われた → 盗まれた値か、返事を受け取れなかった端末。両方とも使えなくする
    expect(await rejectReusedToken(db, token, DAY + TOKEN_REUSE_GRACE_MS + 1000)).toBe(true)
    expect(await verifyAuthToken(db, next)).toBeNull()
    expect(await verifyAuthToken(db, token)).toBeNull()
  })
  it('ログアウトは入れ替えた流れごと消す', async () => {
    const next = await rotateIfDue(db, token, DAY)
    await handleLogout(db, new Request('https://w/', { headers: { Authorization: `Bearer ${next}` } }))
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM auth_tokens').get().n).toBe(0)
  })
  it('期限の切れたトークンは掃除で消える', async () => {
    await cleanupExpiredTokens(db, Date.now() + 31 * 86_400_000)
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM auth_tokens').get().n).toBe(0)
  })
})
