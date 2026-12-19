// 検査が「製品のソース」と「入口のファイル」を選ぶ決まり（TS-001 段階0a）。
// 拡張子で選ぶ所を1か所に寄せ、.ts を入れても検査から黙って外れないようにする（docs/ts-migration-plan.md §6）。
// 入口（Worker の index・RoomDO・constants）は名前を決め打ちにせず、その版のツリーから探す。
// 候補が無い・複数あるときは例外にする（読み落としを「0件で問題なし」にしない）。
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** 製品のソースとして数える拡張子（.d.ts も含む。生成した型は isGenerated で外す） */
export const SOURCE_RE = /\.(js|mjs|ts|mts|vue)$/
/** テストのファイル（app の *.test.js・worker の test/ は呼び出し側で除く） */
export const TEST_RE = /\.(test|spec)\.(m?[jt]s)$|\/__tests__\//
/** 生成した型（wrangler types）。500行の上限と TS の割合の集計から外す（§4-3） */
export const isGenerated = (p) => /(^|\/)worker-configuration\.d\.ts$/.test(p)
export const isSourceFile = (p) => SOURCE_RE.test(p) && !TEST_RE.test(p) && !isGenerated(p)
export const isTestFile = (p) => TEST_RE.test(p)

const ENTRY_EXTS = ['.js', '.mjs', '.ts', '.mts']

/** 作業ツリー（ref なし）か git の ref のファイルを読む。無ければ null */
export function readAt(root, file, ref) {
  if (!ref) return existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null
  try {
    return execFileSync('git', ['-C', root, 'show', `${ref}:${file}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch { return null }
}

const existsAt = (root, file, ref) => {
  if (!ref) return existsSync(join(root, file))
  return execFileSync('git', ['-C', root, 'ls-tree', '--name-only', ref, '--', file], { encoding: 'utf8' }).trim() === file
}

/** 拡張子だけ違う候補（base.js・base.ts …）からちょうど1つを返す。0件・複数は例外 */
export function findOne(root, base, ref) {
  const hits = ENTRY_EXTS.map((e) => base + e).filter((f) => existsAt(root, f, ref))
  if (hits.length !== 1) {
    throw new Error(`${base}.{${ENTRY_EXTS.map((e) => e.slice(1)).join(',')}} が${hits.length ? `複数ある（${hits.join('・')}）` : '見つからない'}（${ref ? ref.slice(0, 12) : '作業ツリー'}）`)
  }
  return hits[0]
}

/** Worker の入口（ルーター）。その版の worker/wrangler.toml の main から決める（build が読むのと同じ所） */
export function workerEntry(root, ref) {
  const where = ref ? ref.slice(0, 12) : '作業ツリー'
  const toml = readAt(root, 'worker/wrangler.toml', ref)
  if (toml == null) throw new Error(`worker/wrangler.toml が読めない（${where}）`)
  const main = toml.match(/^main\s*=\s*"([^"]+)"/m)?.[1]
  if (!main) throw new Error(`worker/wrangler.toml に main が無い（${where}）`)
  const file = `worker/${main.replace(/^\.\//, '')}`
  if (!existsAt(root, file, ref)) throw new Error(`wrangler.toml の main（${file}）が無い（${where}）`)
  return file
}

/**
 * Worker の経路の表を読む文字: 入口と、入口が読む経路の表のファイル（`from './xxxRoutes.js'`。REF-001 で入口から役目ごとに分けた）。
 * 経路を数える検査（check-api-contract・check-docs-links・台帳・テスト）はここを読む。分けた先が読めないのは例外（読み落としを通さない）
 */
export function workerRouteSource(root, ref) {
  const entry = workerEntry(root, ref)
  const src = readAt(root, entry, ref)
  const dir = entry.slice(0, entry.lastIndexOf('/') + 1)
  const parts = [src]
  for (const m of src.matchAll(/\bfrom\s+'\.\/(\w+Routes)\.js'/g)) parts.push(readAt(root, findOne(root, dir + m[1], ref), ref))
  return parts.join('\n')
}

/** 部屋の DO（受けるメッセージの種類を数える所） */
export const roomDoFile = (root, ref) => findOne(root, 'worker/src/RoomDO', ref)
/** Worker の定数 */
export const constantsFile = (root, ref) => findOne(root, 'worker/src/constants', ref)
