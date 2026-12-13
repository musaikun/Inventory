// 品質の測定: TS の割合（ARCH-05・参考。点にしない。TS-001 §11・D-073）。
// App・Worker・shared ごとに「型の検査の対象の TS ファイル ÷ 製品のソースのファイル」。
// .vue は <script lang="ts"> を持つものを TS と数える。テスト・テストの部品・生成した型・型の宣言・設定のファイルは数えない。
// 対象の範囲は tsconfig の include と同じ（app/src（src/workers は tsconfig.worker.json）・worker/src・shared）。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isSourceFile } from '../sourceFiles.mjs'

export const TS_SCOPES = { app: 'app/src', worker: 'worker/src', shared: 'shared' }
const SKIP_DIR = new Set(['node_modules', 'test', 'test-stubs', 'dist', '.wrangler'])
const isConfig = (p) => /(^|\/)[^/]+\.config\.m?[jt]s$/.test(p)
const isDecl = (p) => /\.d\.m?ts$/.test(p)

/** 1つのファイルが TS か（.ts・.mts、または <script lang="ts"> の .vue） */
export function isTs(path, text) {
  if (/\.m?ts$/.test(path)) return true
  return path.endsWith('.vue') && /<script\b[^>]*\blang=["']ts["']/.test(text ?? '')
}

function walk(root, dir, out = []) {
  const abs = join(root, dir)
  if (!existsSync(abs)) return out
  for (const n of readdirSync(abs)) {
    if (SKIP_DIR.has(n)) continue
    const rel = `${dir}/${n}`
    if (statSync(join(root, rel)).isDirectory()) walk(root, rel, out)
    else if (isSourceFile(rel) && !isConfig(rel) && !isDecl(rel)) out.push(rel)
  }
  return out
}

export function tsRatio(root) {
  const v = {}
  for (const [name, dir] of Object.entries(TS_SCOPES)) {
    const files = walk(root, dir)
    const ts = files.filter((f) => isTs(f, f.endsWith('.vue') ? readFileSync(join(root, f), 'utf8') : null)).length
    v[name] = { ts, total: files.length, ratio: files.length ? Math.round((ts / files.length) * 1000) / 1000 : null }
  }
  const ts = Object.values(v).reduce((a, x) => a + x.ts, 0)
  const total = Object.values(v).reduce((a, x) => a + x.total, 0)
  return { v: total ? Math.round((ts / total) * 1000) / 1000 : null, ts, total, ...v }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify({ value: tsRatio(join(import.meta.dirname, '../..')) }))
}
