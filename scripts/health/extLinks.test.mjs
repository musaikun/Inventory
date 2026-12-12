import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractUrls, probeUrl } from './extLinks.mjs'

test('URL を本文から取り出す（日本語・括弧・句読点で切る。例と claude.ai は見ない）', () => {
  assert.deepEqual(extractUrls('見る（https://a.test/x）。次 https://b.test/y, [c](https://c.test/(z)) https://<host>/p https://claude.ai/artifact/q https://example.com/'),
    ['https://a.test/x', 'https://b.test/y', 'https://c.test/(z)'])
})

const res = (status) => async () => ({ status })
test('404・410・名前が引けない は切れ。403・5xx・時間切れは確かでない。パスの無い URL は応えれば ok', async () => {
  assert.equal((await probeUrl('https://a.test/x', res(404))).state, 'broken')
  assert.equal((await probeUrl('https://a.test/x', res(410))).state, 'broken')
  assert.equal((await probeUrl('https://a.test/x', res(403))).state, 'unsure')
  assert.equal((await probeUrl('https://a.test/x', res(200))).state, 'ok')
  assert.equal((await probeUrl('https://a.test', res(404))).state, 'ok')
  assert.equal((await probeUrl('https://a.test/x', async () => { throw Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }) })).state, 'broken')
  assert.equal((await probeUrl('https://a.test/x', async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }) })).state, 'unsure')
})
