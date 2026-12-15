import { test } from 'node:test'
import assert from 'node:assert/strict'
import { comparePair, compareLegal, htmlText, mdText } from './legal.mjs'

const MD = `---\nsummary: x\n---\n# 題\n\n> 改定: 2026\n\n## 1. 目的\n\n本文は **大事** です。[リンク](https://x)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- 項目\n<!-- 内部のメモ -->\n`
const HTML = `<html><head><title>t</title></head><body><nav>戻る</nav><h1>題</h1><p>改定: 2026</p><h2>目的</h2><p>本文は <strong>大事</strong> です。<a href="https://x">リンク</a></p><table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table><ul><li>項目</li></ul><footer>©</footer></body></html>`

test('記号・タグ・節番号・空白を外すと、同じ文面は一致する', () => {
  assert.equal(mdText(MD), htmlText(HTML))
  assert.deepEqual(comparePair(MD, HTML, '目的'), { pass: true, chars: mdText(MD).length - mdText(MD).indexOf('目的') })
})

test('1文字でも違えば、最初の違いの前後を返す', () => {
  const r = comparePair(MD.replace('大事', '重要'), HTML, '目的')
  assert.equal(r.pass, false)
  assert.match(r.md_text, /重要/)
  assert.match(r.html_text, /大事/)
})

test('start がどちらかに無ければ失敗', () => {
  assert.match(comparePair(MD, HTML, '無い文').why, /原文/)
})

test('リポジトリの公開版は原文と一致している', () => {
  const r = compareLegal(process.cwd())
  assert.equal(r.pairs.length, 2)
  assert.ok(r.pass, JSON.stringify(r.pairs))
})

test('外したあとに組み合わさってできるコメント・script も残さない（CodeQL の指摘）', () => {
  assert.equal(mdText('a<!<!-- x -->-- y -->b'), 'ab')
  assert.equal(htmlText('<p>a</p><scr<script>x</script>ipt>alert(1)</script><p>b</p>'), 'ab')
  assert.equal(htmlText('<p>a<!<!-- x -->-- y -->b</p>'), 'ab')
})
