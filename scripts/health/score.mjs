// 品質の測定の採点（HEALTH-001 Phase 1・D-072）。決まりは docs/health-assessment.md、項目と配点は quality/rubric.json。
//
// 純粋な関数: 同じ入力なら同じ結果（入力の並び順にもよらない）。時計・ファイル・ネットワークを読まない。
//   score({ rubric, context, as_of, target: { sha, env }, evidence, collected, acceptedRisks, assumptions, inputsHash })
//   evidence  … 証拠の候補（1件 = 1つの部分）。{ part, sha, env?, artifact?, collected_at, provenance, run_id?, attempt?, status: 'ok'|'error', value, hash }
//   collected … この回に集めようとした部分の ID（集めようとして証拠が無ければ not_run、集めていなければ not_implemented）
//   ledgers   … 必須ケースの台帳（ゲートの required の ledger）。{ [path]: { expected: { 区分: [ケース ID] }, cases: { 区分: [ケース ID] } } }
//               expected = 照合先（台帳の外から数え上げた、あるべきケース）、cases = 台帳に載っているケース。無い台帳は欠測
import { createHash } from 'node:crypto'

const DAY = 86400000
const ORDER = { fail: 0, unknown: 1, accepted_exception: 2, pass: 3 }
const round1 = (x) => Math.round(x * 10) / 10

export const canonical = (v) => {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']'
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}'
  return JSON.stringify(v ?? null)
}
export const sha256 = (s) => createHash('sha256').update(s).digest('hex')
export const evidenceHash = (e) => e.hash ?? sha256(canonical({ ...e, hash: undefined }))

// ---- 証拠の選び方（scoring.evidence_selection） ----
export function selectEvidence(part, candidates, { context, as_of, target, maxAgeDays }) {
  const now = Date.parse(as_of)
  const ok = candidates.filter((e) => {
    if (e.part !== part.id) return false
    const t = Date.parse(e.collected_at)
    if (!(t <= now)) return false
    if (part.freshness === 'per_sha') return e.sha === target.sha
    if (part.freshness === 'per_env') return context === 'release' && e.sha === target.sha && e.env === target.env && now - t <= 35 * DAY
    return now - t <= maxAgeDays * DAY
  })
  ok.sort((a, b) =>
    (b.sha === target.sha) - (a.sha === target.sha) ||
    Date.parse(b.collected_at) - Date.parse(a.collected_at) ||
    (b.attempt ?? 1) - (a.attempt ?? 1) ||
    (evidenceHash(a) < evidenceHash(b) ? -1 : evidenceHash(a) > evidenceHash(b) ? 1 : 0))
  return ok
}

// ---- 受容（依存だけ。advisory・artifact・package・versions で照合し、緩和のテストがその SHA で緑のときだけ効く） ----
export function acceptedFor(finding, artifact, ev, acceptedRisks, as_of) {
  return (acceptedRisks?.risks ?? []).find((r) =>
    r.type === 'dependency' &&
    r.match.artifact === artifact && r.match.advisory === finding.advisory && r.match.package === finding.package &&
    r.match.versions.includes(finding.version) &&
    Date.parse(r.accepted_utc) <= Date.parse(as_of) && Date.parse(as_of) < Date.parse(r.expires_utc) &&
    r.mitigation.tests.every((t) => ev.value?.mitigation?.[t.id] === true))
}
// 依存の audit の1件の証拠 → { unaccepted, accepted }
export function auditSplit(ev, acceptedRisks, as_of) {
  const out = { unaccepted: [], accepted: [] }
  for (const f of ev.value?.findings ?? []) {
    if (!['high', 'critical'].includes(f.severity)) continue
    ;(acceptedFor(f, ev.artifact, ev, acceptedRisks, as_of) ? out.accepted : out.unaccepted).push(f)
  }
  return out
}

// ---- 部分の値 → 違反の有無（ゲートと B の項目で使う） ----
// 'pass' | 'fail' | 'accepted'
function partVerdict(part, ev, req, acceptedRisks, as_of) {
  const v = ev.value ?? {}
  if (req?.field) return v[req.field] === true ? 'pass' : v[req.field] === false ? 'fail' : null
  if ('findings' in v) {
    const s = auditSplit(ev, acceptedRisks, as_of)
    return s.unaccepted.length ? 'fail' : s.accepted.length ? 'accepted' : 'pass'
  }
  if (typeof v.pass === 'boolean') return v.pass ? 'pass' : 'fail'
  return null
}

// ---- 項目の採点（scoring.types） ----
export function typeScore(item, value) {
  const s = item.scoring
  if (s.type === 'B') return typeof value.pass === 'boolean' ? (value.pass ? 1 : 0) : null
  if (s.type === 'T') {
    if (typeof value.v !== 'number' || s.full == null) return null
    const better = s.better === 'higher' ? (a, b) => a >= b : (a, b) => a <= b
    return better(value.v, s.full) ? 1 : better(value.v, s.half) ? 0.5 : 0
  }
  if (s.type === 'R') {
    if (typeof value.num !== 'number' || typeof value.den !== 'number') return null
    if (value.den === 0) return s.on_empty === 'pass' ? 1 : s.on_empty === 'fail' ? 0 : 'n_a'
    const r = value.num / value.den
    return Math.min(1, Math.max(0, (r - s.floor) / (s.full_at - s.floor)))
  }
  if (s.type === 'C') return typeof value.n === 'number' ? Math.max(0, 1 - s.step * value.n) : null
  return null
}

const statusOf = (s) => (s === 1 ? 'pass' : s > 0 ? 'partial' : 'fail')

// 複数の部分の項目: 要る部分がそろえば値をまとめて採点。欠けていても、確かめた違反があれば B は fail（ゲートと同じ順）
function combine(item, picked) {
  const vals = picked.map((p) => p.ev?.value)
  if (item.id === 'CICD-01') {
    const get = (name) => picked.find((p) => p.part.id === `CICD-01.${name}`)?.ev?.value?.pass
    const one = get('ruleset'), two = [get('detector'), get('events'), get('trial')]
    if (one === undefined || two.some((x) => x === undefined)) return null
    return { v: (one ? 1 : 0) + (two.every(Boolean) ? 1 : 0) }
  }
  // SEC-04: 分子（台帳のケースがあり候補で通った経路）は run が数える。台帳の部分（照合先が全部あるか）は欠けていないことだけ見る
  if (item.id === 'SEC-04') {
    const run = picked.find((p) => p.part.id === 'SEC-04.run')?.ev?.value
    const ledger = picked.find((p) => p.part.id === 'SEC-04.ledger')?.ev?.value
    if (!run || typeof ledger?.pass !== 'boolean') return null
    return { num: ledger.pass ? run.num : Math.min(run.num, run.den - (ledger.absent?.length ?? 1)), den: run.den }
  }
  if (item.scoring.type === 'B') {
    if (vals.some((v) => v?.pass === undefined)) return null
    return { pass: vals.every((v) => v.pass) }
  }
  return picked.length === 1 ? vals[0] : null
}

export function score(input) {
  const { rubric, context = 'daily', as_of, target, evidence = [], collected = [], acceptedRisks, assumptions = {}, ledgers = {} } = input
  const S = rubric.scoring
  const collectedSet = new Set(collected)
  const sorted = [...evidence].sort((a, b) => (evidenceHash(a) < evidenceHash(b) ? -1 : 1))
  const used = []

  const pick = (part, artifact) => {
    const all = sorted.filter((e) => e.part === part.id && (artifact === undefined || e.artifact === artifact))
    const sel = selectEvidence(part, all, { context, as_of, target, maxAgeDays: S.max_age_days[part.frequency] })[0]
    if (sel) {
      used.push({ part: part.id, artifact, hash: evidenceHash(sel), provenance: sel.provenance, run_id: sel.run_id ?? null })
      if (sel.status === 'error') return { ev: null, reason: 'error' }
      return { ev: sel }
    }
    return { ev: null, reason: all.length ? 'stale' : collectedSet.has(part.id) ? 'not_run' : 'not_implemented' }
  }

  // ---- 項目 ----
  // 1項目をその場面の部分で判定する（公開時の release_requires もこれで見る）
  const judgeItem = (item, parts) => {
    const base = { id: item.id, domain: item.domain, name: item.name, points: item.points, kind: item.kind }
    const scored = item.points > 0 && !item.provisional
    const artifacts = item.id === 'SUPP-01' ? rubric.artifacts.map((a) => a.id) : [undefined]
    const picked = parts.flatMap((part) => artifacts.map((a) => ({ part, artifact: a, ...pick(part, a) })))
    const missing = picked.filter((p) => !p.ev)
    const prov = picked.filter((p) => p.ev).map((p) => p.ev.provenance)
    let value = null, s = null
    if (item.id === 'SUPP-01') {
      if (picked.some((p) => p.ev && auditSplit(p.ev, acceptedRisks, as_of).unaccepted.length)) s = 0
      else if (!missing.length) s = 1
      value = { artifacts: picked.map((p) => ({ artifact: p.artifact, ...(p.ev ? auditSplit(p.ev, acceptedRisks, as_of) : { missing: true }) })) }
    } else if (missing.length) {
      if (item.scoring.type === 'B' && picked.some((p) => p.ev?.value?.pass === false)) s = 0
    } else {
      value = combine(item, picked)
      if (value?.na === true) {
        if (item.na) return { ...base, status: 'n_a', why: value.why ?? null }
        value = null
      }
      if (value) s = typeScore(item, value)
      if (s === 'n_a') return { ...base, status: 'n_a', why: 'on_empty' }
    }
    if (!scored) return { ...base, status: 'info', value: value ?? picked.find((p) => p.ev)?.ev.value ?? null, reason: missing[0]?.reason }
    if (s === null || s === undefined) {
      const reason = missing[0]?.reason ?? 'error'
      return { ...base, status: 'unknown', reason, s: 0, missing: missing.map((p) => ({ part: p.part.id, ...(p.artifact ? { artifact: p.artifact } : {}), reason: p.reason })) }
    }
    return { ...base, status: statusOf(s), s, value: value ?? undefined, provenance: prov }
  }
  const partsIn = (item) => item.evidence_parts.filter((p) => p.contexts.includes(context))
  const items = rubric.items.map((item) => (context === 'release' || !partsIn(item).length
    ? { id: item.id, domain: item.domain, name: item.name, points: item.points, kind: item.kind, status: 'not_judged' }
    : judgeItem(item, partsIn(item))))

  // ---- 領域と総合 ----
  const cOf = (prov, kind) => {
    const w = S.confidence_weight
    const list = [...(prov ?? []).map((p) => w[p] ?? w.ai), ...(kind.includes('ai') ? [w.ai] : []), ...(kind.includes('human') ? [w.human] : [])]
    return list.length ? Math.min(...list) : w.run
  }
  const agg = (list) => {
    const live = list.filter((i) => ['pass', 'partial', 'fail', 'unknown'].includes(i.status))
    const W = live.reduce((a, i) => a + i.points, 0)
    if (!W) return null
    const got = live.reduce((a, i) => a + i.points * (i.s ?? 0), 0)
    const unk = live.filter((i) => i.status === 'unknown').reduce((a, i) => a + i.points, 0)
    const ver = live.filter((i) => i.status !== 'unknown')
    const vw = ver.reduce((a, i) => a + i.points, 0)
    return {
      confirmed: 100 * got / W, upper: 100 * (got + unk) / W, coverage: (W - unk) / W,
      confidence: vw ? ver.reduce((a, i) => a + i.points * cOf(i.provenance, i.kind), 0) / vw : null,
      counts: { pass: live.filter((i) => i.status === 'pass').length, partial: live.filter((i) => i.status === 'partial').length, fail: live.filter((i) => i.status === 'fail').length, unknown: live.filter((i) => i.status === 'unknown').length },
    }
  }
  const domains = rubric.domains.map((d) => ({ id: d.id, name: d.name, weight: d.weight, ...(agg(items.filter((i) => i.domain === d.id)) ?? { na: true }) }))
  const weighted = (ds) => {
    const live = ds.filter((d) => !d.na)
    const W = live.reduce((a, d) => a + d.weight, 0)
    if (!W) return null
    const sum = (k) => live.reduce((a, d) => a + d.weight * d[k], 0) / W
    const conf = live.filter((d) => d.confidence != null)
    const cw = conf.reduce((a, d) => a + d.weight * d.coverage, 0)
    return { confirmed: sum('confirmed'), upper: sum('upper'), coverage: sum('coverage'), confidence: cw ? conf.reduce((a, d) => a + d.weight * d.coverage * d.confidence, 0) / cw : null }
  }
  const rankOf = (x) => rubric.ranks.find((r) => round1(x) >= r.min).rank
  const overall = context === 'daily' ? weighted(domains) : null
  if (overall) overall.rank = rankOf(overall.confirmed)
  const views = context === 'daily' ? rubric.views.map((v) => {
    const r = v.domains ? weighted(domains.filter((d) => v.domains.includes(d.id))) : agg(items.filter((i) => v.items_prefix.some((p) => i.id.startsWith(p + '-'))))
    return { id: v.id, name: v.name, ...(r ? { ...r, rank: rankOf(r.confirmed) } : { na: true }) }
  }) : []

  // ---- ゲート（gate_rule） ----
  const partById = new Map(rubric.items.flatMap((i) => i.evidence_parts.map((p) => [p.id, p])))
  // 台帳つきの必須（gate_rule）: 台帳が無い → unknown ／ 照合先にあるケースが台帳に無い → fail（走った結果によらない）／
  // 台帳は完全で、要るケースの結果が fail → fail ／ 結果が欠ける → unknown ／ 全部 pass → pass
  const ledgerResult = (q, part) => {
    const L = ledgers[q.ledger]
    const r = (state, extra) => ({ id: q.id, state, ...extra })
    if (!L) return r('unknown', { reason: 'not_implemented', missing: 'ledger' })
    if (q.sections.some((sec) => !Array.isArray(L.expected?.[sec]))) return r('unknown', { reason: 'not_implemented', missing: 'expected' })
    const expected = q.sections.flatMap((sec) => L.expected[sec])
    const listed = new Set(q.sections.flatMap((sec) => L.cases?.[sec] ?? []))
    const absent = expected.filter((id) => !listed.has(id)).sort()
    if (absent.length) return r('fail', { absent_cases: absent })
    const { ev, reason } = pick(part)
    if (!ev) return r('unknown', { reason, missing: 'run' })
    const got = ev.value?.cases ?? {}
    const failed = expected.filter((id) => got[id] === 'fail').sort()
    if (failed.length) return r('fail', { failed_cases: failed })
    const notRun = expected.filter((id) => got[id] !== 'pass').sort()
    return notRun.length ? r('unknown', { reason: 'not_run', missing: 'cases', not_run_cases: notRun }) : r('pass')
  }
  const gates = rubric.gates.map((g) => {
    const reqs = g.required.filter((q) => q.contexts.includes(context))
    if (!reqs.length) return { id: g.id, name: g.name, state: 'not_judged' }
    const results = reqs.flatMap((q) => {
      const part = partById.get(q.part)
      const arts = q.per_artifact ? rubric.artifacts.map((a) => a.id) : [undefined]
      if (q.ledger) return [ledgerResult(q, part)]
      return arts.map((a) => {
        const { ev, reason } = pick(part, a)
        if (!ev) return { id: q.id, artifact: a, state: 'unknown', reason }
        const v = partVerdict(part, ev, q, acceptedRisks, as_of)
        return { id: q.id, artifact: a, state: v === 'pass' ? 'pass' : v === 'fail' ? 'fail' : v === 'accepted' ? 'accepted_exception' : 'unknown', reason: v ? undefined : 'error' }
      })
    })
    let state = results.reduce((w, r) => (ORDER[r.state] < ORDER[w] ? r.state : w), 'pass')
    if (state === 'accepted_exception' && !g.release_exception) state = 'fail'
    return { id: g.id, name: g.name, state, results }
  })
  const judged = gates.filter((g) => g.state !== 'not_judged')
  // 正式公開（release）は、ゲートに加えて views.readiness.release_requires（復旧訓練・バックアップ）が合格であること。欠測は合格にしない
  const requires = context === 'release'
    ? (rubric.views.find((v) => v.id === 'readiness')?.release_requires ?? []).map((id) => {
      const item = rubric.items.find((i) => i.id === id)
      const r = judgeItem(item, partsIn(item))
      return { id, state: r.status, ...(r.reason ? { reason: r.reason } : {}), ...(r.missing ? { missing: r.missing } : {}) }
    })
    : []
  const ready = judged.every((g) => g.state === 'pass' || g.state === 'accepted_exception') && requires.every((x) => x.state === 'pass')
  const readiness = { state: ready ? '準備済み' : '公開保留', accepted: judged.some((g) => g.state === 'accepted_exception'), ...(context === 'release' ? { requires } : {}) }

  // ---- 入力の指紋 ----
  const fingerprint = sha256(canonical({
    as_of, context, target, rubric_sha256: input.rubricHash ?? sha256(canonical(rubric)),
    accepted_sha256: sha256(canonical(acceptedRisks ?? {})), attestations_sha256: sha256(canonical(input.attestations ?? {})),
    used: [...new Set(used.map((u) => u.hash))].sort(),
    collected: [...new Set(collected)].sort(),
    ledgers_sha256: sha256(canonical(ledgers)),
    tools: input.tools ?? {}, assumptions,
  }))

  // 測定の成否（品質の点と分ける）: 集めようとした部分のうち、証拠が取れた・検査が落ちた・証拠が無い
  const attempted = [...new Set(collected)].sort()
  const st = (p) => (sorted.some((e) => e.part === p && e.status === 'error') ? 'error' : sorted.some((e) => e.part === p) ? 'ok' : 'none')
  const collection = { attempted: attempted.length, ok: attempted.filter((p) => st(p) === 'ok').length, error: attempted.filter((p) => st(p) === 'error'), none: attempted.filter((p) => st(p) === 'none') }

  const r1 = (o) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' && ['confirmed', 'upper'].includes(k) ? round1(v) : typeof v === 'number' && ['coverage', 'confidence'].includes(k) ? Math.round(v * 1000) / 1000 : v]))
  return {
    rubric_version: rubric.version, context, as_of, target, fingerprint,
    assumptions, collection,
    overall: r1(overall), domains: domains.map(r1), views: views.map(r1), gates, readiness, items,
  }
}
