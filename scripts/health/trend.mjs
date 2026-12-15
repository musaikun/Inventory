// 品質の測定: 前回との比較と課題の追跡（HEALTH-001 Phase 4 D・health-assessment §7）。
// 前回の状態は巻物の issue（label health）の本文の隠しコメントに置く（点・ゲートの状態・課題の ID だけ。公開してよい粒度）。
// 課題の指紋は項目 ID・ゲート ID。正常に測れた回に2回続けて見えなければ解消。測れなかった回（unknown）は数えない。
// issue を別に立てるのは、ゲートの不合格と、致命・高の項目の不合格だけ。下がった・新しい課題が出たときだけ巻物にコメントする（通知）。

const MARK = 'health-state'
export const DROP_POINTS = 1 // 総合の確定点がこれ以上下がったら知らせる
const CLEAN_RUNS = 2

export function readState(body) {
  const m = String(body ?? '').match(new RegExp(`<!-- ${MARK} (\\{.*?\\}) -->`))
  if (!m) return null
  try { return JSON.parse(m[1]) } catch { return null }
}
export const writeState = (s) => `<!-- ${MARK} ${JSON.stringify(s)} -->`

/** 今回の課題: 不合格のゲートと、不合格・一部の項目。file = 別の issue を立てるもの */
export function findings(r, rubric) {
  const sev = new Map(rubric.items.map((i) => [i.id, i.severity]))
  return [
    ...r.gates.filter((g) => g.state === 'fail').map((g) => ({ fp: g.id, name: g.name, file: true })),
    ...r.items.filter((i) => i.status === 'fail' || i.status === 'partial')
      .map((i) => ({ fp: i.id, name: i.name, file: i.status === 'fail' && ['critical', 'high'].includes(sev.get(i.id)) })),
  ]
}

/** その指紋を今回ちゃんと測れたか（測れていない回は「見えない」に数えない） */
function measured(r, fp) {
  const g = r.gates.find((x) => x.id === fp)
  if (g) return !['unknown', 'not_judged'].includes(g.state)
  const i = r.items.find((x) => x.id === fp)
  return !!i && i.status !== 'unknown'
}

/** 課題の台帳を進める。opened = 新しい・再発、closed = 2回続けて見えない */
export function track(prev = {}, r, rubric, date) {
  const now = findings(r, rubric)
  const issues = {}, opened = [], closed = []
  for (const f of now) {
    const p = prev[f.fp]
    issues[f.fp] = { since: p?.since ?? date, clean: 0, file: f.file, ...(p?.issue ? { issue: p.issue } : {}) }
    if (!p) opened.push(f)
  }
  for (const [fp, p] of Object.entries(prev)) {
    if (issues[fp]) continue
    if (!measured(r, fp)) { issues[fp] = p; continue }
    const clean = (p.clean ?? 0) + 1
    if (clean >= CLEAN_RUNS) closed.push({ fp, ...p })
    else issues[fp] = { ...p, clean }
  }
  return { issues, opened, closed }
}

/** 前回より下がったところ: 総合の確定点と、合格だったゲート */
export function drops(prev, r) {
  if (!prev) return []
  const out = []
  if (typeof prev.overall === 'number' && prev.overall - r.overall.confirmed >= DROP_POINTS) out.push(`総合 ${prev.overall} → ${r.overall.confirmed}`)
  for (const g of r.gates) if (prev.gates?.[g.id] === 'pass' && g.state !== 'pass') out.push(`${g.id} 合格 → ${g.state}`)
  return out
}

export function stateOf(r, issues) {
  return { v: 1, as_of: r.as_of, sha: r.target?.sha?.slice(0, 8), overall: r.overall.confirmed, gates: Object.fromEntries(r.gates.map((g) => [g.id, g.state])), issues }
}

/** 巻物へのコメント（通知）。下がった・新しい課題が無ければ null（初回は基準づくりなので知らせない） */
export function notice({ prev, down, opened, closed, runUrl }) {
  if (!prev || (!down.length && !opened.length)) return null
  const L = ['<!-- health-notice -->', '**品質の測定: 前回から変わった**', '']
  if (down.length) L.push(`- 下がった: ${down.join('・')}`)
  if (opened.length) L.push(`- 新しい課題: ${opened.map((f) => f.fp).join('・')}`)
  if (closed.length) L.push(`- 解消（2回続けて見えない）: ${closed.map((c) => c.fp).join('・')}`)
  if (runUrl) L.push('', `run: ${runUrl}`)
  return L.join('\n')
}

export const findingTitle = (f) => `品質の課題 ${f.fp}: ${f.name}`
export const fpOfTitle = (t) => String(t).match(/^品質の課題 ([A-Z0-9-]+):/)?.[1] ?? null

/**
 * issue を書く（run.mjs --issue）。api = { get(path) → JSON, send(method, path, data) → JSON }
 * 巻物（label health）を書き換え、課題の issue（label health-finding）を立てる・開き直す・閉じ、下がったら巻物にコメント
 */
export function syncIssues({ repo, result, rubric, body, runUrl, api }) {
  const day = result.as_of.slice(0, 10)
  const label = (name, color, description) => { try { api.send('POST', `repos/${repo}/labels`, { name, color, description }) } catch { /* 既にある */ } }
  label('health', '0e8a16', '品質の測定（日次）')
  const open = api.get(`repos/${repo}/issues?labels=health&state=open&per_page=10`).filter((i) => !i.pull_request)
  const prev = readState(open[0]?.body)
  const t = track(prev?.issues, result, rubric, day)
  const down = drops(prev, result)
  const filed = t.opened.filter((f) => f.file)
  if (filed.length || t.closed.some((c) => c.issue)) {
    label('health-finding', 'd93f0b', '品質の測定の課題（ゲートの不合格・致命と高）')
    const known = new Map(api.get(`repos/${repo}/issues?labels=health-finding&state=all&per_page=100`).filter((i) => !i.pull_request).map((i) => [fpOfTitle(i.title), i]))
    for (const f of filed) {
      const old = known.get(f.fp)
      const msg = `${f.fp} が不合格（${day}）。中身は R2 の health/HEALTH.md。正常に2回続けて見えなければ閉じる${runUrl ? `\n\nrun: ${runUrl}` : ''}`
      if (old && old.state !== 'open') {
        api.send('PATCH', `repos/${repo}/issues/${old.number}`, { state: 'open' })
        api.send('POST', `repos/${repo}/issues/${old.number}/comments`, { body: `再発。${msg}` })
      }
      t.issues[f.fp].issue = old ? old.number : api.send('POST', `repos/${repo}/issues`, { title: findingTitle(f), body: msg, labels: ['health-finding'] }).number
    }
    for (const c of t.closed.filter((x) => x.issue)) {
      api.send('POST', `repos/${repo}/issues/${c.issue}/comments`, { body: `正常に2回続けて見えないので閉じる（${day}）` })
      api.send('PATCH', `repos/${repo}/issues/${c.issue}`, { state: 'closed', state_reason: 'completed' })
    }
  }
  const o = result.overall
  const title = `品質の測定: ${o.confirmed}（${o.rank}）・${result.readiness.state}`
  const full = `${body}\n\n${writeState(stateOf(result, t.issues))}`
  const num = open[0]
    ? (api.send('PATCH', `repos/${repo}/issues/${open[0].number}`, { title, body: full }), open[0].number)
    : api.send('POST', `repos/${repo}/issues`, { title, body: full, labels: ['health'] }).number
  const note = notice({ prev, down, opened: t.opened, closed: t.closed, runUrl })
  if (note) api.send('POST', `repos/${repo}/issues/${num}/comments`, { body: note })
  return { created: !open[0], tracked: Object.keys(t.issues).length, opened: t.opened.length, closed: t.closed.length, down: down.length }
}
