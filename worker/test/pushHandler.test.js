import { afterEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { sendWebPush } from '../src/webPush.js'
import { deletePushSubscription, handleCron, savePushSubscription } from '../src/pushHandler.js'

// 送信そのもの（暗号化・VAPID）は src/webPush.test.js で確かめる。ここは何を誰に送るか
vi.mock('../src/webPush.js', () => ({ sendWebPush: vi.fn(async () => 201) }))

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))

function base64Url(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function validSubscription(endpoint = 'https://push.example.com/subscription/abc') {
  const publicKey = new Uint8Array(65).fill(1)
  publicKey[0] = 0x04
  return {
    endpoint,
    keys: {
      p256dh: base64Url(publicKey),
      auth: base64Url(new Uint8Array(16).fill(2)),
    },
  }
}

function createD1FromCurrentSchema() {
  const sqlite = new DatabaseSync(':memory:')
  for (const file of readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(join(migrationsDir, file), 'utf8'))
  }

  function prepare(sql) {
    let values = []
    const statement = {
      bind(...nextValues) {
        values = nextValues
        return statement
      },
      async first() {
        return sqlite.prepare(sql).get(...values) ?? null
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...values) }
      },
      async run() {
        const result = sqlite.prepare(sql).run(...values)
        return { success: true, meta: { changes: Number(result.changes) } }
      },
    }
    return statement
  }

  return {
    sqlite,
    db: {
      prepare,
      async batch(statements) {
        const results = []
        sqlite.exec('BEGIN')
        try {
          for (const statement of statements) results.push(await statement.run())
          sqlite.exec('COMMIT')
          return results
        } catch (error) {
          sqlite.exec('ROLLBACK')
          throw error
        }
      },
    },
  }
}

describe('handleCron', () => {
  let sqlite

  afterEach(() => {
    sqlite?.close()
    sqlite = undefined
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('現在の全migrationを適用したschemaでcron全体を実行できる', async () => {
    const current = createD1FromCurrentSchema()
    sqlite = current.sqlite

    await expect(handleCron({
      DB: current.db,
      // stale-session queryまで通す。private keyが無いため通知送信は行われない。
      VAPID_PUBLIC_KEY: 'test-public-key',
    })).resolves.toBeUndefined()
  })

  it('active sessionは開始から24時間超・7日以内だけ再開通知する（選んだ時刻＝既定のJST 9時に、1回だけ）', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-25T00:00:00.000Z'))
    const current = createD1FromCurrentSchema()
    sqlite = current.sqlite
    sqlite.exec(`
      INSERT INTO stores (shop_code, created_at, updated_at)
      VALUES ('ABCDEF', '2026-07-25T03:00:00.000Z', '2026-07-25T03:00:00.000Z');
      INSERT INTO push_subscriptions (shop_code, endpoint, p256dh, auth)
      VALUES ('ABCDEF', 'https://push.example/sub', 'p256dh', 'auth');
      INSERT INTO sessions (id, shop_code, started_at, status, item_count)
      VALUES
        ('stale', 'ABCDEF', datetime('now', '-25 hours'), 'active', 0),
        ('fresh', 'ABCDEF', datetime('now', '-23 hours'), 'active', 0),
        ('too-old', 'ABCDEF', datetime('now', '-8 days'), 'active', 0);
    `)

    await handleCron({
      DB: current.db,
      VAPID_PUBLIC_KEY: 'test-public-key',
      VAPID_PRIVATE_KEY: 'test-private-key',
    })

    expect(sendWebPush).toHaveBeenCalledTimes(1)
    const payload = sendWebPush.mock.calls[0][1]
    expect(payload.tag).toBe('stale-session')

    // 次の時間（毎時の cron）でも、同じ途中の棚卸には二度送らない
    await handleCron({ DB: current.db, VAPID_PUBLIC_KEY: 'test-public-key', VAPID_PRIVATE_KEY: 'test-private-key' })
    expect(sendWebPush).toHaveBeenCalledTimes(1)
  })

  it('ONの端末には全部送る。日付の通知は、その人がいつも最初に開く時刻に（記録が無ければ9時）', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-05T05:00:00.000Z'))   // JST 14:00（月曜）
    const current = createD1FromCurrentSchema()
    sqlite = current.sqlite
    sqlite.prepare(`INSERT INTO stores (shop_code, created_at, updated_at) VALUES ('ABCDEF', '2026-07-25T03:00:00.000Z', '2026-07-25T03:00:00.000Z')`).run()
    // 以前の端末が送ってきた「やることの日はオフ」は読まない
    sqlite.prepare(`INSERT INTO push_subscriptions (shop_code, endpoint, p256dh, auth, prefs_json, actor_id) VALUES ('ABCDEF', 'https://push.example/a', 'p', 'a', ?, 'st_a')`)
      .run(JSON.stringify({ taskDay: { on: false } }))
    sqlite.prepare(`INSERT INTO push_subscriptions (shop_code, endpoint, p256dh, auth, actor_id) VALUES ('ABCDEF', 'https://push.example/b', 'p', 'a', 'owner')`).run()
    // st_a はいつも JST 14時台に最初に開く。owner は記録なし（9時）
    for (const d of ['2026-10-01', '2026-10-02', '2026-10-03']) {
      sqlite.prepare(`INSERT INTO work_sessions (shop_code, actor_id, name, started_at, last_seen_at) VALUES ('ABCDEF', 'st_a', '山田', ?, ?)`)
        .run(`${d}T05:10:00.000Z`, `${d}T06:00:00.000Z`)
    }
    sqlite.prepare(`INSERT INTO tasks (id, shop_code, task_date, body, created_at, updated_at) VALUES ('t1', 'ABCDEF', '2026-10-06', '霜取り', 'x', 'x')`).run()
    sqlite.prepare(`INSERT INTO store_configs (shop_code, config_json, updated_at) VALUES ('ABCDEF', ?, 'x')`)
      .run(JSON.stringify({ orderSchedules: [{ id: 'v', name: '青果', days: [1], deadline: '15:00' }] }))

    await handleCron({ DB: current.db, VAPID_PUBLIC_KEY: 'k', VAPID_PRIVATE_KEY: 'k' })
    const sent = sendWebPush.mock.calls.map(c => [c[0].endpoint, c[1].body])
    expect(sent).toEqual([
      ['https://push.example/a', '明日のやること：霜取り'],
      ['https://push.example/a', '「青果」の発注の締切は 15:00 です（あと1時間）🧾'],
      ['https://push.example/b', '「青果」の発注の締切は 15:00 です（あと1時間）🧾'],
    ])
  })
})

describe('発注の締切の設定が崩れていても毎時の通知は止まらない（TS-001 の留め）', () => {
  let sqlite
  afterEach(() => { sqlite?.close(); vi.useRealTimers(); sendWebPush.mockClear() })

  for (const cfg of ['null', '{"orderSchedules":{"v":1}}', '{"orderSchedules":null}', '[1]', '{']) {
    it(`config_json が ${cfg} なら発注の通知は送らず、ほかは送る`, async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-10-05T00:00:00.000Z'))   // JST 9:00
      const current = createD1FromCurrentSchema()
      sqlite = current.sqlite
      sqlite.prepare(`INSERT INTO stores (shop_code, created_at, updated_at) VALUES ('ABCDEF', 'x', 'x')`).run()
      sqlite.prepare(`INSERT INTO push_subscriptions (shop_code, endpoint, p256dh, auth, actor_id) VALUES ('ABCDEF', 'https://push.example/b', 'p', 'a', 'owner')`).run()
      sqlite.prepare(`INSERT INTO tasks (id, shop_code, task_date, body, created_at, updated_at) VALUES ('t1', 'ABCDEF', '2026-10-05', '霜取り', 'x', 'x')`).run()
      sqlite.prepare(`INSERT INTO store_configs (shop_code, config_json, updated_at) VALUES ('ABCDEF', ?, 'x')`).run(cfg)
      await handleCron({ DB: current.db, VAPID_PUBLIC_KEY: 'k', VAPID_PRIVATE_KEY: 'k' })
      const sent = sendWebPush.mock.calls.map(c => c[1].body)
      expect(sent.some(b => b.includes('霜取り'))).toBe(true)
      expect(sent.some(b => b.includes('発注'))).toBe(false)
    })
  }
})

describe('push subscription persistence', () => {
  let sqlite

  afterEach(() => sqlite?.close())

  it('無効なURL・鍵をDBへ保存しない', async () => {
    const current = createD1FromCurrentSchema()
    sqlite = current.sqlite
    sqlite.exec(`INSERT INTO stores (shop_code) VALUES ('AAAAAA')`)
    const result = await savePushSubscription(current.db, 'AAAAAA', {
      endpoint: 'http://localhost/push',
      keys: { p256dh: 'invalid', auth: '' },
    })

    expect(result._status).toBe(400)
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n).toBe(0)
  })

  // TS へ移す前の留め（TS-001 段階2）: 物でない購読・文字でない鍵は保存しない
  it('物でない購読・文字でない鍵は 400', async () => {
    const current = createD1FromCurrentSchema()
    sqlite = current.sqlite
    sqlite.exec(`INSERT INTO stores (shop_code) VALUES ('AAAAAA')`)
    const good = validSubscription()
    for (const sub of [null, 'x', [good], { ...good, keys: [good.keys] }, { ...good, keys: { ...good.keys, p256dh: 5 } }, { ...good, keys: { ...good.keys, auth: {} } }, { ...good, endpoint: 7 }]) {
      expect((await savePushSubscription(current.db, 'AAAAAA', sub))._status).toBe(400)
    }
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n).toBe(0)
    expect(await savePushSubscription(current.db, 'AAAAAA', good)).toEqual({ ok: true })
  })

  it('別店舗は既存endpointを奪取・削除できない', async () => {
    const current = createD1FromCurrentSchema()
    sqlite = current.sqlite
    sqlite.exec(`INSERT INTO stores (shop_code) VALUES ('AAAAAA'), ('BBBBBB')`)
    const subscription = validSubscription()

    expect(await savePushSubscription(current.db, 'AAAAAA', subscription)).toEqual({ ok: true })
    const conflict = await savePushSubscription(current.db, 'BBBBBB', subscription)
    expect(conflict._status).toBe(409)
    const afterConflict = sqlite.prepare(
      'SELECT shop_code FROM push_subscriptions WHERE endpoint = ?'
    ).get(subscription.endpoint)
    expect(afterConflict.shop_code).toBe('AAAAAA')

    expect(await deletePushSubscription(current.db, 'BBBBBB', subscription.endpoint)).toEqual({ ok: true })
    const afterDelete = sqlite.prepare(
      'SELECT shop_code FROM push_subscriptions WHERE endpoint = ?'
    ).get(subscription.endpoint)
    expect(afterDelete.shop_code).toBe('AAAAAA')
  })
})
