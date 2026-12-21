// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
// PDF を開く設定と、pdfjs-dist の既知の脆弱性（GHSA-hq66-cqwq-w95j。6.2.108 で直った）の前提に当たらないことの固定。
// その脆弱性は「PDF 内のスクリプトを有効にした使い方（enableScripting）」と「スクリプトを許す CSP」が前提。
// この App は canvas への描画と文字の取り出ししか使わない。使い方を広げるときは、このテストを見直す。
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pdfDocumentOptions } from './pdfjsOptions.js'

const appRoot = process.cwd()   // vitest は app/ を cwd として実行する

function sourceFiles(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p))
    else if (/\.(js|ts|vue)$/.test(name) && !/\.(test\.[jt]s|d\.ts)$/.test(name)) out.push(p)
  }
  return out
}

describe('pdfDocumentOptions', () => {
  it('XFA を組み立てず、スクリプトの設定を持たない（渡すのはこの4つだけ）', () => {
    const o = pdfDocumentOptions(new Uint8Array(1), 'https://x/cmaps/')
    expect(Object.keys(o).sort()).toEqual(['cMapPacked', 'cMapUrl', 'data', 'enableXfa'])
    expect(o.enableXfa).toBe(false)
    expect(o.cMapPacked).toBe(true)
  })

  it('pdfjs は legacy build を読む（通常の build は Safari 18・Chrome 125 以上）', () => {
    const files = sourceFiles(resolve(appRoot, 'src'))
    const imports = files.flatMap(f => [...readFileSync(f, 'utf8').matchAll(/['"](pdfjs-dist[^'"]*)['"]/g)].map(m => m[1]))
    const runtime = imports.filter(s => s !== 'pdfjs-dist')   // 'pdfjs-dist' は型だけ（import type）
    expect(runtime.length).toBeGreaterThan(0)
    for (const s of runtime) expect(s).toMatch(/^pdfjs-dist\/legacy\/build\//)
  })
})

describe('pdfjs の使い方（脆弱性の前提に当たらない）', () => {
  const files = sourceFiles(resolve(appRoot, 'src'))
  const using = files.filter(f => readFileSync(f, 'utf8').includes('pdfjs-dist'))

  it('PDF を開くのは pdfDocumentOptions だけ', () => {
    for (const f of using) {
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/getDocument\(([^)]*)/g)) expect(m[1], f).toMatch(/^pdfDocumentOptions\(/)
    }
    expect(using.length).toBeGreaterThan(0)
  })

  it('注釈レイヤー・PDF 内のスクリプト・ビューア部品を使わない', () => {
    for (const f of files.filter(f => !f.endsWith('pdfjsOptions.ts'))) {   // 設定の説明文は除く
      const src = readFileSync(f, 'utf8')
      expect(src, f).not.toMatch(/AnnotationLayer|enableScripting|pdfjs-dist\/web|pdf_viewer|PDFScriptingManager/)
    }
  })

  it('公開 CSP はスクリプトの埋め込み・eval を許さない', () => {
    const headers = readFileSync(resolve(appRoot, 'public/_headers'), 'utf8')
    const scriptSrc = headers.match(/script-src([^;]*)/)?.[1] ?? ''
    expect(scriptSrc).toContain("'self'")
    expect(scriptSrc).not.toMatch(/'unsafe-inline'|'unsafe-eval'|\*|data:|blob:/)
    expect(headers).toMatch(/object-src 'none'/)
  })
})
