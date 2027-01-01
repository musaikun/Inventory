// 品質の測定: 必須ケースの台帳（HEALTH-001 Phase 4 C）。
// 照合先（要るケースの一覧）はここに持ち、台帳（quality/*-cases.json）は「どのテストがそのケースを確かめるか」だけを持つ。
// 台帳からケースを消しても、照合先に残るので score.mjs が fail（absent_cases）にする。
// テストは台帳に書いたファイルだけ vitest で走らせ、名前で結果を引く（1ケース = 書いたテストが全部 pass）。
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { extractWorkerRoutes, workerRouteList } from '../check-api-contract.mjs'
import { roomDoFile, workerRouteSource } from '../sourceFiles.mjs'

export const DATA_LEDGER = 'quality/data-cases.json'
export const AUTHZ_LEDGER = 'quality/authz-cases.json'
export const SYNC_LEDGER = 'quality/sync-cases.json'
export const EXPECTED = {
  [SYNC_LEDGER]: {
    reconnect: ['host_return', 'guest_rejoin', 'offline_edit'],
    converge: ['same_item', 'store_merge', 'stale_save', 'deleted', 'config_merge'],
  },
  [DATA_LEDGER]: {
    tamper: ['valid', 'modify', 'delete', 'reorder'],
    deletion: ['d1', 'do', 'r2', 'retry'],
    finalize: ['same_resend', 'different_resend', 'race', 'audit_no_double'],
  },
}
// 権限の取り消しの種類（SEC-16）。止める・消す・権限を外す・ログアウト・オーナーの入り直し・店の削除の受付
export const REVOCATIONS = ['staff_stop', 'staff_delete', 'grants_reduce', 'logout', 'owner_relogin', 'deletion_pending']

/** RoomDO が受けるメッセージの種類: 振り分けの表（_ROOM_HANDLERS の ['種類', 処理]）と、その場で返す ping */
export function roomMessageTypes(src) {
  const table = src.match(/const _ROOM_HANDLERS = new Map[^\n]*\n([\s\S]*?)\n\]\)/)
  if (!table) throw new Error('RoomDO の _ROOM_HANDLERS が読めない')
  return ['ping', ...[...table[1].matchAll(/\['(\w+)',/g)].map((m) => m[1])]
}

/**
 * 認可の照合先を台帳の外から数える: Worker の全経路（check-api-contract と同じ読み取り）と RoomDO が受けるメッセージの種類。
 * 経路を read・write・websocket のどれに置くかは台帳の区分に従い、台帳に無い経路は write に入れる（→ absent で fail）。
 * store_boundary は店の ID を URL に持つ経路（b: を付ける）。
 */
export function authzExpected(root, ledger) {
  const routes = extractWorkerRoutes(workerRouteSource(root))
  const types = roomMessageTypes(readFileSync(join(root, roomDoFile(root)), 'utf8')).map((t) => `msg:${t}`)
  const label = new Map(['read', 'websocket'].flatMap((s) => (ledger?.sections?.[s] ?? []).map((c) => [c.id, s])))
  const at = (s) => routes.filter((r) => (label.get(r) ?? 'write') === s)
  return {
    read: at('read'), write: at('write'), websocket: [...at('websocket'), ...types],
    store_boundary: routes.filter((r) => /^\/(store|img|room)\//.test(r)).map((r) => `b:${r}`),
    revocation: REVOCATIONS,
  }
}
// 削除を確かめる保存先（DATA-03 の分母）。retry は保存先ではないので関門だけで見る
const STORES = ['d1', 'do', 'r2']

export function readLedger(root, path) {
  const p = join(root, path)
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null
}

/** score.mjs に渡す形: { [path]: { expected, cases: { 区分: [ID] } } }。台帳が無いものは入れない（unknown になる） */
export function ledgerInputs(root) {
  const out = {}
  for (const path of [DATA_LEDGER, AUTHZ_LEDGER]) {
    const L = readLedger(root, path)
    if (!L) continue
    const expected = path === AUTHZ_LEDGER ? authzExpected(root, L) : EXPECTED[path]
    out[path] = { expected, cases: Object.fromEntries(Object.entries(L.sections ?? {}).map(([s, cs]) => [s, cs.map((c) => c.id)])) }
  }
  return out
}

/** vitest の JSON（testResults）と台帳から、ケースごとの pass/fail。書いたテストが見つからないケースは fail（台帳が古い） */
export function caseResults(ledger, testResults, root) {
  const status = new Map()
  for (const f of testResults) {
    const file = relative(root, f.name).split(sep).join('/')
    for (const a of f.assertionResults ?? []) status.set(`${file}\u0000${a.title}`, a.status)
  }
  const cases = {}
  const missing = []
  for (const cs of Object.values(ledger.sections ?? {})) {
    for (const c of cs) {
      const got = (c.tests ?? []).map((t) => status.get(`${t.file}\u0000${t.title}`))
      got.forEach((s, i) => { if (s === undefined) missing.push({ id: c.id, title: c.tests[i].title }) })
      cases[c.id] = got.length && got.every((s) => s === 'passed') ? 'pass' : 'fail'
    }
  }
  return { cases, missing }
}

/** 台帳に書いたテストを package ごとに走らせる。exec は collect-repo の run（cmd, args, cwd） */
export function runLedgerTests(root, ledger, exec) {
  const byPkg = {}
  for (const cs of Object.values(ledger.sections ?? {})) {
    for (const c of cs) for (const t of c.tests ?? []) {
      const [pkg, ...rest] = t.file.split('/')
      ;(byPkg[pkg] ??= new Set()).add(rest.join('/'))
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'))
  const results = []
  try {
    for (const [pkg, files] of Object.entries(byPkg)) {
      const out = join(dir, `${pkg}.json`)
      const r = exec('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${out}`, ...files], join(root, pkg))
      if (!existsSync(out)) return { error: `${pkg} の vitest が結果を書かなかった（code ${r.code}）` }
      results.push(...JSON.parse(readFileSync(out, 'utf8')).testResults)
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
  return caseResults(ledger, results, root)
}

const pick = (cases, ids) => Object.fromEntries(ids.filter((id) => id in cases).map((id) => [id, cases[id]]))

/** G-DATA-2 の3つの証拠の値（DATA-02.run・DATA-03.run・DATA-10.run） */
export function dataParts(ledger, { cases, missing }) {
  const sec = (s) => (ledger.sections?.[s] ?? []).map((c) => c.id)
  const exp = EXPECTED[DATA_LEDGER]
  const all = (s) => exp[s].every((id) => cases[id] === 'pass')
  const miss = (s) => missing.filter((m) => sec(s).includes(m.id))
  return {
    'DATA-02.run': { pass: all('tamper'), cases: pick(cases, sec('tamper')), missing_tests: miss('tamper') },
    'DATA-03.run': { num: STORES.filter((id) => cases[id] === 'pass').length, den: STORES.length, cases: pick(cases, sec('deletion')), missing_tests: miss('deletion') },
    'DATA-10.run': { pass: all('finalize'), cases: pick(cases, sec('finalize')), missing_tests: miss('finalize') },
  }
}

/** G-SEC-4 の証拠の値。SEC-04.run（経路の数: 台帳のケースが全部通った経路 / 全経路）・SEC-16.run・SEC-04.ledger（照合先が台帳に全部ある） */
export function authzParts(expected, ledger, { cases, missing }) {
  const ids = (secs) => secs.flatMap((s) => expected[s])
  const listed = new Set(Object.values(ledger.sections ?? {}).flat().map((c) => c.id))
  const routeIds = ids(['read', 'write', 'websocket'])
  const routes = routeIds.filter((id) => !id.startsWith('msg:'))
  const b = ids(['store_boundary', 'revocation'])
  const absent = [...routeIds, ...b].filter((id) => !listed.has(id)).sort()
  const miss = (want) => missing.filter((m) => want.includes(m.id))
  return {
    'SEC-04.run': { num: routes.filter((id) => cases[id] === 'pass').length, den: routes.length, cases: pick(cases, routeIds), missing_tests: miss(routeIds) },
    'SEC-16.run': { pass: b.every((id) => cases[id] === 'pass'), cases: pick(cases, b), missing_tests: miss(b) },
    'SEC-04.ledger': { pass: absent.length === 0, absent },
  }
}

/**
 * 台帳を持たず、Worker の全経路をそのままケースにする検査（経路ごとのテストの名前は it.each と同じ形）。
 * SEC-05: 本文の上限（入口で全経路に効くので、全経路で確かめる）。SDD-02: 経路と api-design.md の表（部屋の経路は action ごと）
 */
export const BODY_TEST = 'worker/test/bodyLimit.sqlite.test.js'
export const bodyTitle = (shape) => `${shape} は上限を超えた本文を、処理の前に 413 で断る`
export const API_DOC_TEST = 'worker/test/apiDoc.sqlite.test.js'
export const apiDocTitle = (shape) => `${shape} は api-design.md とメソッド・認可が合う`
export function bodySections(root) {
  const src = workerRouteSource(root)
  const cases = (key, routes, file, title) => routes.map((s) => ({ id: `${key}:${s}`, tests: [{ file, title: title(s) }] }))
  return {
    body_limit: cases('body', extractWorkerRoutes(src), BODY_TEST, bodyTitle),
    api_doc: cases('doc', workerRouteList(src), API_DOC_TEST, apiDocTitle),
  }
}
/** SEC-05.monthly（413 を確かめた経路 / 全経路）・SDD-02.push（表と合う経路 / 全経路） */
export function bodyParts(sections, { cases, missing }) {
  const part = (key) => {
    const ids = sections[key].map((c) => c.id)
    return {
      num: ids.filter((id) => cases[id] === 'pass').length, den: ids.length,
      failed: ids.filter((id) => cases[id] !== 'pass'), missing_tests: missing.filter((m) => ids.includes(m.id)).length,
    }
  }
  return { 'SEC-05.monthly': part('body_limit'), 'SDD-02.push': part('api_doc') }
}

/**
 * 関門の E2E の記録（Playwright の list）から、台帳のケースごとの pass・fail。行は `✓ … tests/core/<file>:<行> › <名前> (…)`。
 * 同じテストが複数行（やり直し）なら最後の行で決める。行が無いテストは missing（台帳が古い・走っていない）
 */
export function e2eCaseResults(ledger, log) {
  const lines = String(log).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split('\n')
  const cases = {}, missing = []
  for (const cs of Object.values(ledger.sections ?? {})) {
    for (const c of cs) {
      const got = (c.tests ?? []).map((t) => {
        const file = t.file.replace(/^e2e\//, '')
        const hit = lines.filter((l) => l.includes(`${file}:`) && (l.includes(`› ${t.title} (`) || l.trimEnd().endsWith(`› ${t.title}`)) && /[✓✘×]/.test(l)).pop()
        if (!hit) missing.push({ id: c.id, title: t.title })
        return hit && /✓/.test(hit)
      })
      cases[c.id] = got.length && got.every(Boolean) ? 'pass' : 'fail'
    }
  }
  return { cases, missing }
}

/** DATA-08（reconnect）・DATA-09（converge）の値。照合先のケースが台帳に無ければ通さない */
export function syncParts(ledger, { cases, missing }) {
  const exp = EXPECTED[SYNC_LEDGER]
  const part = (s) => {
    const listed = new Set((ledger.sections?.[s] ?? []).map((c) => c.id))
    const absent = exp[s].filter((id) => !listed.has(id))
    return { pass: !absent.length && exp[s].every((id) => cases[id] === 'pass'), cases: pick(cases, exp[s]), absent, missing_tests: missing.filter((m) => exp[s].includes(m.id)) }
  }
  return { 'DATA-08.push': part('reconnect'), 'DATA-09.push': part('converge') }
}

/**
 * 関門（CI の Worker test）: Worker のテストの結果（vitest の JSON）だけで、認可とデータの台帳を照らす。
 * 台帳に書いたテストが実在して通っているか・照合先のケースが台帳に全部あるか。測定（日次）を待たずに push で止める。
 * 台帳のテストが Worker の外（e2e など）を指すものは、ここでは見ない。返すのは問題の一覧（空なら通る）
 */
export function ledgerGate(root, testResults) {
  const problems = []
  for (const path of [AUTHZ_LEDGER, DATA_LEDGER]) {
    const L = readLedger(root, path)
    if (!L) { problems.push(`${path} が無い`); continue }
    const worker = { ...L, sections: Object.fromEntries(Object.entries(L.sections ?? {}).map(([s, cs]) =>
      [s, cs.filter((c) => (c.tests ?? []).length && c.tests.every((t) => t.file.startsWith('worker/')))])) }
    const { cases, missing } = caseResults(worker, testResults, root)
    for (const m of missing) problems.push(`${path}: ${m.id} のテスト「${m.title}」が無い`)
    const missed = new Set(missing.map((m) => m.id))
    for (const [id, s] of Object.entries(cases)) if (s !== 'pass' && !missed.has(id)) problems.push(`${path}: ${id} のテストが通っていない`)
    const listed = new Set(Object.values(L.sections ?? {}).flat().map((c) => c.id))
    const expected = path === AUTHZ_LEDGER ? authzExpected(root, L) : EXPECTED[path]
    for (const id of [...new Set(Object.values(expected).flat())].filter((id) => !listed.has(id)).sort()) problems.push(`${path}: ${id} が台帳に無い`)
  }
  return problems
}
