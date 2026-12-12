// 前回との比較と課題の追跡（trend.mjs）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drops, findingTitle, findings, fpOfTitle, notice, readState, stateOf, syncIssues, track, writeState } from './trend.mjs'

const rubric = { items: [{ id: 'SEC-01', severity: 'high' }, { id: 'UX-02', severity: 'medium' }, { id: 'DATA-02', severity: 'critical' }] }
const result = ({ overall = 40, gates = {}, items = {} } = {}) => ({
  as_of: '2026-12-12T00:00:00Z', target: { sha: 'abcdef0123' }, overall: { confirmed: overall },
  gates: Object.entries(gates).map(([id, state]) => ({ id, name: id, state })),
  items: Object.entries(items).map(([id, status]) => ({ id, name: id, status })),
})

test('状態は本文の隠しコメントに置き、読み戻せる。壊れていれば無い扱い', () => {
  const s = stateOf(result({ gates: { 'G-1': 'pass' } }), { 'SEC-01': { since: '2026-12-01', clean: 0 } })
  assert.deepEqual(readState(`本文\n\n${writeState(s)}`), s)
  assert.equal(readState('<!-- health-state {壊れ} -->'), null)
  assert.equal(readState(undefined), null)
})

test('別の issue を立てるのはゲートの不合格と、致命・高の不合格だけ', () => {
  const f = findings(result({ gates: { 'G-1': 'fail', 'G-2': 'unknown' }, items: { 'SEC-01': 'fail', 'UX-02': 'fail', 'DATA-02': 'partial', 'X-1': 'pass' } }), rubric)
  assert.deepEqual(f.map((x) => [x.fp, x.file]), [['G-1', true], ['SEC-01', true], ['UX-02', false], ['DATA-02', false]])
})

test('正常に測れた回が2回続けて見えなければ解消。測れなかった回は数えない。また出たら数え直す', () => {
  const d = '2026-12-12'
  let t = track({}, result({ items: { 'SEC-01': 'fail' } }), rubric, d)
  assert.deepEqual(t.opened.map((f) => f.fp), ['SEC-01'])
  t = track(t.issues, result({ items: { 'SEC-01': 'unknown' } }), rubric, d)
  assert.deepEqual([t.issues['SEC-01'].clean, t.closed.length], [0, 0])
  t = track(t.issues, result({ items: { 'SEC-01': 'pass' } }), rubric, d)
  assert.equal(t.issues['SEC-01'].clean, 1)
  t = track(t.issues, result({ items: { 'SEC-01': 'fail' } }), rubric, d)
  assert.deepEqual([t.issues['SEC-01'].clean, t.opened.length], [0, 0])
  t = track(t.issues, result({ items: { 'SEC-01': 'pass' } }), rubric, d)
  t = track(t.issues, result({ items: { 'SEC-01': 'pass' } }), rubric, d)
  assert.deepEqual([t.closed.map((c) => c.fp), Object.keys(t.issues)], [['SEC-01'], []])
})

test('下がった: 総合の確定点が1点以上、または合格だったゲートが合格でなくなった。初回は知らせない', () => {
  const prev = stateOf(result({ overall: 40, gates: { 'G-1': 'pass', 'G-2': 'fail' } }), {})
  assert.deepEqual(drops(prev, result({ overall: 39.5, gates: { 'G-1': 'pass', 'G-2': 'fail' } })), [])
  assert.deepEqual(drops(prev, result({ overall: 38.9, gates: { 'G-1': 'unknown', 'G-2': 'fail' } })), ['総合 40 → 38.9', 'G-1 合格 → unknown'])
  assert.equal(notice({ prev: null, down: [], opened: [{ fp: 'X' }], closed: [] }), null)
  assert.equal(notice({ prev, down: [], opened: [], closed: [{ fp: 'Y' }] }), null)
  assert.match(notice({ prev, down: ['総合 40 → 38'], opened: [{ fp: 'SEC-01' }], closed: [{ fp: 'Y' }] }), /下がった: 総合 40 → 38[\s\S]*新しい課題: SEC-01[\s\S]*解消.*Y/)
})

test('課題の issue の題から指紋を読み戻す', () => {
  assert.equal(fpOfTitle(findingTitle({ fp: 'G-SEC-4', name: '認可' })), 'G-SEC-4')
  assert.equal(fpOfTitle('ほかの issue'), null)
})

// GitHub の issue を手元の配列で真似る
function fakeGitHub() {
  const issues = [], comments = []
  const api = {
    get: (path) => {
      const [, q] = path.split('?'), p = new URLSearchParams(q)
      return issues.filter((i) => i.labels.includes(p.get('labels')) && (p.get('state') === 'all' || i.state === p.get('state')))
    },
    send: (method, path, data) => {
      if (path.endsWith('/labels')) throw new Error('already exists')
      const num = Number(path.match(/issues\/(\d+)/)?.[1])
      if (path.endsWith('/comments')) { comments.push({ num, body: data.body }); return {} }
      if (method === 'POST') { const i = { number: issues.length + 1, state: 'open', ...data }; issues.push(i); return i }
      Object.assign(issues.find((i) => i.number === num), data)
      return {}
    },
  }
  return { api, issues, comments }
}
const day = (r, d) => ({ ...r, as_of: `${d}T00:00:00Z`, readiness: { state: '公開保留' }, overall: { ...r.overall, rank: 'E' } })

test('巻物は1件を書き換え、課題の issue は立てる・閉じる・再発で開き直す。下がったときだけコメント', () => {
  const g = fakeGitHub()
  const run = (r, d) => syncIssues({ repo: 'o/r', result: day(r, d), rubric, body: '本文', api: g.api })
  assert.deepEqual(run(result({ overall: 40, items: { 'SEC-01': 'fail', 'UX-02': 'fail' } }), '2026-12-01'), { created: true, tracked: 2, opened: 2, closed: 0, down: 0 })
  assert.deepEqual(g.issues.map((i) => [i.labels[0], i.title.split(':')[0]]), [['health-finding', '品質の課題 SEC-01'], ['health', '品質の測定']])
  assert.equal(g.comments.length, 0, '初回は知らせない')

  run(result({ overall: 38, items: { 'SEC-01': 'fail', 'UX-02': 'pass', 'DATA-02': 'fail' } }), '2026-12-02')
  assert.equal(g.issues.filter((i) => i.labels.includes('health')).length, 1)
  assert.match(g.comments.at(-1).body, /下がった: 総合 40 → 38[\s\S]*新しい課題: DATA-02/)
  assert.ok(g.issues.some((i) => i.title.startsWith('品質の課題 DATA-02')))

  run(result({ overall: 41, items: { 'SEC-01': 'pass', 'UX-02': 'pass', 'DATA-02': 'fail' } }), '2026-12-03')
  run(result({ overall: 41, items: { 'SEC-01': 'pass', 'UX-02': 'pass', 'DATA-02': 'fail' } }), '2026-12-04')
  assert.equal(g.issues.find((i) => i.title.startsWith('品質の課題 SEC-01')).state, 'closed')
  assert.ok(readState(g.issues.find((i) => i.labels.includes('health')).body).issues['DATA-02'].issue)

  run(result({ overall: 41, items: { 'SEC-01': 'fail', 'DATA-02': 'fail' } }), '2026-12-05')
  const sec = g.issues.filter((i) => i.title.startsWith('品質の課題 SEC-01'))
  assert.deepEqual([sec.length, sec[0].state], [1, 'open'], '再発は同じ issue を開き直す')
  assert.match(g.comments.find((c) => c.num === sec[0].number && c.body.startsWith('再発')).body, /SEC-01 が不合格/)
})
