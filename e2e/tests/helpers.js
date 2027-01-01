// 画面操作の共通手順。文言で探す（ユーザーが見ているものと同じ物を押す）。
import { expect } from '@playwright/test'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

// playwright は e2e/ で起動する（npx playwright test・CI も working-directory: e2e）。
// このファイルは CommonJS に変換されるので import.meta は使えない
const E2E_DIR = process.cwd()

/**
 * 新規登録の回数制限（IP あたり1時間5回・SEC-005）を、E2E のローカル D1 でだけ戻す。
 * 1回の実行で店舗を5つより多く作るため。start-worker.sh と同じ D1（e2e/.state）を wrangler で直接触る。
 * 本番・preview の D1 には触れない（--local のみ）。
 */
export function resetRegisterLimit() {
  localSql("DELETE FROM ip_attempts WHERE kind = 'register'")
}

/**
 * E2E のローカル D1（e2e/.state）にだけ SQL を流す。テストの前提を作る用（本番・preview には触れない）。
 * Worker（wrangler dev）が開いている SQLite のファイルへ直接書く。以前は 1 回ごとに `npx wrangler d1 execute` を
 * 起動しており、1 回およそ 1 秒かかっていた（店を作るたびに呼ぶので E2E の時間の半分近く）
 */
export function localSql(command) {
  const dir = path.join(process.env.E2E_STATE_DIR || path.join(E2E_DIR, '.state'), 'v3', 'd1', 'miniflare-D1DatabaseObject')
  // Wrangler 4 の Miniflare は同じ場所に metadata.sqlite も置く（DB 本体はハッシュ名の1つだけ）
  const files = readdirSync(dir).filter(f => f.endsWith('.sqlite') && f !== 'metadata.sqlite')
  if (files.length !== 1) throw new Error(`E2E の D1 のファイルが1つに決まらない: ${dir} (${files.join(', ')})`)
  const db = new DatabaseSync(path.join(dir, files[0]))
  try { db.exec('PRAGMA busy_timeout = 5000'); db.exec(command) } finally { db.close() }
}

export const PIN = '583920'   // オーナーの暗証番号は6桁（D-036）

/** confirm() は自動で OK。出た文言は記録して、テストから確かめられるようにする */
export function acceptDialogs(page) {
  const seen = []
  page.on('dialog', (d) => { seen.push(d.message()); d.accept() })
  return seen
}

/** 新規登録して店舗コードを返す。終わるとホーム */
export async function registerStore(page, storeName = 'E2E店') {
  resetRegisterLimit()
  await page.goto('/')
  await page.getByText('ログイン・店舗の登録').click()
  await page.getByRole('button', { name: '新規登録' }).click()
  await page.getByPlaceholder('例：渋谷カフェ').fill(storeName)
  const pins = page.getByPlaceholder('●●●●●●', { exact: true })
  await pins.nth(0).fill(PIN)
  await pins.nth(1).fill(PIN)
  await page.getByRole('button', { name: '登録して店舗コードを発行' }).click()
  const code = (await page.locator('.shop-code-value').innerText()).trim()
  expect(code).toMatch(/^[A-Z0-9]{6,8}$/)
  await page.getByRole('button', { name: 'ホームへ進む' }).click()
  await expect(page.getByText(storeName)).toBeVisible()
  return code
}

/** 店舗コード + PIN でログイン（別端末を想定） */
export async function login(page, code, pin = PIN) {
  await page.goto('/')
  await page.getByText('ログイン・店舗の登録').click()
  await page.getByPlaceholder('例：ABCDEF').first().fill(code)
  await page.getByPlaceholder('●●●●●●', { exact: true }).first().fill(pin)
  await page.getByRole('button', { name: /ログイン/ }).last().click()
}

/** ホームから棚卸を始める（品目ゼロの店舗用） */
export async function startFirstStocktake(page) {
  await page.getByText('棚卸', { exact: true }).first().click()
  await page.getByText('数えながら登録して始める').click()
  await page.getByRole('button', { name: 'はじめる' }).click()
}

/** 棚卸画面で新しい品目を登録し、テンキーで数量を入れて確定する */
export async function addItemWithQty(page, name, qty) {
  const box = page.getByPlaceholder(/例：コーヒー/)
  await box.fill(name)
  await box.press('Enter')
  await page.getByRole('button', { name: '登録して数量へ' }).click()
  for (const ch of String(qty)) {
    await page.getByRole('button', { name: ch, exact: true }).click()
  }
  await page.getByRole('button', { name: '確定', exact: true }).click()
  await expect(page.getByText(`${name} を更新しました`)).toBeVisible()
}

export async function completeStocktake(page) {
  await page.getByRole('button', { name: /棚卸完了/ }).click()
  // 確認はアプリの中のシートで訊く（0.209.0。以前はブラウザ標準の confirm）
  await expect(page.getByText('棚卸を完了しますか？')).toBeVisible()
  await page.getByRole('button', { name: '完了する', exact: true }).click()
  await expect(page.getByText('棚卸を完了しました')).toBeVisible()
  // 終えた直後にまとめが出る（0.206.0）。閉じてホームへ
  await expect(page.getByText('棚卸が終わりました')).toBeVisible()
  await page.getByRole('button', { name: '閉じる', exact: true }).click()
}

/** 棚卸中のホストがルームを作り、招待リンク（パス以降）を返す。終わると棚卸画面に戻る */
export async function openRoom(host) {
  await host.getByTitle('招待して、スタッフのスマホをつなぐ').click()
  const link = (await host.getByText(/\?store=[A-Z0-9]+&s=/).innerText()).trim()
  await host.getByText('棚卸に戻る').click()
  return link.replace(/^https?:\/\/[^/?]+/, '')
}

/** 招待リンクから、ログインしていない端末がゲストとして参加する。使い方の案内は閉じる。
 *  setup(ctx) はページを開く前に呼ぶ（WebSocket の中継を仕込むなど） */
export async function joinAsGuest(browser, invitePath, name, { setup } = {}) {
  const ctx = await browser.newContext()
  if (setup) await setup(ctx)
  const page = await ctx.newPage()
  acceptDialogs(page)
  await page.goto(invitePath)
  await expect(page.getByText('参加者の名前を入力してください')).toBeVisible()
  await page.getByPlaceholder(/./).last().fill(name)
  await page.getByRole('button', { name: '参加する' }).click()
  await expect(page.getByText('参加しました', { exact: true })).toBeVisible()
  const intro = page.getByRole('button', { name: 'はじめる' })
  if (await intro.isVisible().catch(() => false)) await intro.click()
  return { ctx, page }
}

/** 一覧の品目の行（数量の列）。行の名前は「なす 編集 削除 5」の形なので先頭の品目名で探す
 *  （ホストの画面は品目名が独立した要素でなく、getByText の完全一致では拾えない） */
export function qtyCell(page, item) {
  const esc = item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return page.getByRole('row', { name: new RegExp(`^${esc}(\\s|$)`) }).getByRole('cell').last()
}

/** 一覧から品目を開き、テンキーで数を打って確定する。数が入っている品目は「上書き」、まだの品目は「確定」 */
export async function overwriteQty(page, item, qty) {
  await qtyCell(page, item).click()
  for (const ch of String(qty)) {
    await page.getByRole('button', { name: ch, exact: true }).click()
  }
  const over = page.getByRole('button', { name: /上書き/ })
  if (await over.isVisible().catch(() => false)) await over.click()
  else await page.getByRole('button', { name: '確定', exact: true }).click()
  await expect(qtyCell(page, item)).toHaveText(new RegExp(`^\\s*${qty}\\b`))
}

/**
 * ルームの WebSocket を中継して、テストから本当に切れるようにする。
 * Chromium の setOffline は張ってある WebSocket を切らない（送ったものはブラウザ内で止まり、戻ると届く）ため、
 * それだけでは再接続の経路を通らない。cut() で今の接続を閉じ、restore() まで新しい接続も閉じる。
 */
export async function controllableRoomSocket(ctx) {
  let blocked = false
  let opened = 0
  const live = new Set()
  await ctx.routeWebSocket(/\/room\/[A-Z0-9]+\/ws/, (ws) => {
    if (blocked) { ws.close(); return }
    opened++
    ws.connectToServer()
    live.add(ws)
    ws.onClose(() => live.delete(ws))
  })
  return {
    get opened() { return opened },
    async cut() {
      blocked = true
      await ctx.setOffline(true)
      for (const ws of [...live]) await ws.close()
    },
    /** ページは読めるが、ルームへの接続は切れたまま（再読み込みするとき） */
    async pageOnline() { await ctx.setOffline(false) },
    async restore() {
      blocked = false
      await ctx.setOffline(false)
    },
  }
}

/** ローカル Worker の API を、その端末のトークンで直接読む（画面に出ない保存先＝D1 を確かめる） */
export async function apiGet(page, apiPath, { token: given } = {}) {
  const port = Number(process.env.E2E_WORKER_PORT || 8787)
  return page.evaluate(async ({ url, given }) => {
    const token = given ?? localStorage.getItem('_auth_token')
    const r = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    return { status: r.status, body: await r.json().catch(() => null) }
  }, { url: `http://127.0.0.1:${port}${apiPath}`, given: given ?? null })
}

/** ホーム（棚卸の外）から、今日2回目の棚卸を「別の棚卸」として始める */
export async function startAnotherStocktakeToday(page) {
  await page.getByText('棚卸', { exact: true }).first().click()
  await page.getByText('ひとりで始める').click()
  await expect(page.getByText('今日はもう棚卸をしています')).toBeVisible()
  await page.getByText('別の棚卸として新しく始める').click()
}

export const STAFF_PIN = '472915'

/**
 * オーナーの端末でスタッフを招待し、別の端末で申請 → オーナーが承認 → スタッフとして入るまで。
 * 招待の鍵はクリップボードにしか出ないので、招待を作る API の応答から受け取る。
 * 返す page は、スタッフとしてログインしてホームにいる端末。
 */
export async function inviteAndJoinStaff(browser, owner, name) {
  await owner.getByText('スタッフ', { exact: true }).first().click()
  await owner.getByRole('button', { name: 'スタッフを招待する' }).click()
  await owner.locator('#inv-name').fill(name)
  const res = owner.waitForResponse((r) => r.url().includes('/staff/invites') && r.request().method() === 'POST')
  await owner.getByRole('button', { name: '招待を出す' }).click()
  const { invite } = await (await res).json()

  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  acceptDialogs(page)
  await page.goto(`/?join=${invite.token}`)
  await page.locator('#sj-name').fill(name)
  await page.locator('#sj-pin').fill(STAFF_PIN)
  await page.locator('#sj-pin2').fill(STAFF_PIN)
  await page.getByRole('button', { name: '参加を申請する' }).click()
  await expect(page.getByText(`${name}さんの参加を申請しました。`)).toBeVisible()

  // オーナー: 招待を閉じてスタッフ画面を開き直すと申請が出る → 承認
  await owner.getByRole('button', { name: '閉じる' }).click()
  await owner.getByRole('button', { name: '戻る', exact: true }).click()
  await owner.getByText('スタッフ', { exact: true }).first().click()
  await expect(owner.getByText(`${name}さんから参加の申請`)).toBeVisible()
  await owner.getByRole('button', { name: '承認', exact: true }).click()
  await owner.getByRole('button', { name: '戻る', exact: true }).click()

  // スタッフの端末は承認を拾ってそのまま入る
  await expect(page.getByText('承認されました')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'はじめる' }).click()
  await expect(page.getByText(`参加が承認されました。${name}さん、ようこそ`)).toBeVisible()
  return { ctx, page }
}

/** ホームの2画面を、右上のボタンで切り替える（ボタンには行き先の名前が出る。もうその画面なら押さない） */
export async function showHomePage(page, name) {
  const b = page.locator('.ht-sw-b')
  if ((await b.textContent()).trim() === name) await b.dispatchEvent('click')
}
