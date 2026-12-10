#!/usr/bin/env node
// 基準（quality/rubric.json）そのものの検査（HEALTH-001 Phase 1）。採点の前に回す。
//   node scripts/health/check-rubric.mjs   … 誤りがあれば終了コード 1
// ID の重複・参照切れ・重みの合計・採点の種類ごとの欄・na と on_empty・証拠の部分と場面・ゲートの参照・
// 受容の照合と緩和のテストの実在・1項目の影響と AI の合計の上限（na で外れうる項目を外した最悪も）・文書の項目数
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ITEM_ID = /\b(?:REQ|SDD|ARCH|CODE|DATA|UX|DOCS|KM|HARN|CTX|AGENT|QA|SEC|SUPP|CICD|DX|OBS|SRE|PERF|FIN)-\d{2}\b/g
const CTX_OF = { sha: 'daily,release', head: 'daily', repo: 'daily,release', candidate: 'release' }

export function checkRubric(r, { acceptedRisks = { risks: [] }, exists = () => true, doc = null } = {}) {
  const err = []
  const S = r.scoring
  const ids = new Set(r.items.map((i) => i.id))
  const domains = new Set(r.domains.map((d) => d.id))
  const parts = new Map()
  if (ids.size !== r.items.length) err.push('項目 ID が重複している')
  if (Math.abs(r.domains.reduce((a, d) => a + d.weight, 0) - 1) > 1e-9) err.push('領域の重みの合計が1でない')
  const scored = (i) => i.points > 0 && !i.provisional && i.evidence_parts.some((p) => p.contexts.includes('daily'))
  for (const i of r.items) {
    const s = i.scoring
    if (!domains.has(i.domain)) err.push(`${i.id}: 領域 ${i.domain} が無い`)
    if (i.points !== S.points_by_severity[i.severity]) err.push(`${i.id}: 配点が重大度と合わない`)
    if ((s.type === 'info') !== (i.points === 0)) err.push(`${i.id}: info と配点0が合わない`)
    if (s.type === 'B' && !s.pass_when) err.push(`${i.id}: B に pass_when が無い`)
    if (s.type === 'T' && i.points > 0 && !i.provisional && !(Number.isFinite(s.full) && Number.isFinite(s.half) && i.threshold_basis)) err.push(`${i.id}: T の境界か根拠が無い`)
    if (s.type === 'R' && (!(s.full_at > s.floor) || !['n_a', 'fail', 'pass'].includes(s.on_empty))) err.push(`${i.id}: R の欄`)
    if (s.type === 'R' && s.on_empty === 'n_a' && !i.na) err.push(`${i.id}: on_empty が n_a なのに na が無い`)
    if (s.type === 'C' && !(s.step > 0 && s.counts)) err.push(`${i.id}: C の欄`)
    if (i.na && /未確認|未登録|鍵|権限/.test(i.na)) err.push(`${i.id}: na に unknown の条件が書いてある`)
    if ('frequency' in i) err.push(`${i.id}: frequency は evidence_parts から導く`)
    if (!i.evidence_parts.length) err.push(`${i.id}: 証拠の部分が無い`)
    for (const p of i.evidence_parts) {
      if (parts.has(p.id)) err.push(`${p.id}: 部分の ID が重複`)
      parts.set(p.id, { ...p, item: i.id })
      if (!p.id.startsWith(i.id + '.')) err.push(`${p.id}: 部分の ID は「項目.名前」`)
      if (!(p.frequency in S.max_age_days)) err.push(`${p.id}: 頻度 ${p.frequency}`)
      if (CTX_OF[p.subject] !== p.contexts.join(',')) err.push(`${p.id}: subject と場面が合わない`)
    }
    const text = JSON.stringify({ ...i, id: undefined, from_v1: undefined })
    for (const m of text.match(ITEM_ID) ?? []) if (!ids.has(m)) err.push(`${i.id}: 無い項目 ${m} に触れている`)
  }
  for (const g of r.gates) {
    if (g.fails_when) err.push(`${g.id}: fails_when は使わない（required で判定）`)
    for (const q of g.required) {
      const p = parts.get(q.part)
      if (!p) { err.push(`${q.id}: 部分 ${q.part} が無い`); continue }
      if (!g.items.includes(p.item)) err.push(`${q.id}: items に無い項目の部分`)
      if (q.contexts.join(',') !== p.contexts.join(',')) err.push(`${q.id}: 場面が部分と違う`)
    }
    for (const x of g.items) if (!g.required.some((q) => q.part.startsWith(x + '.'))) err.push(`${g.id}: ${x} を見る required が無い`)
    if (g.release_exception && g.id !== 'G-SEC-2') err.push(`${g.id}: 受容を許すのは G-SEC-2 だけ（D-072 の追記2）`)
  }
  for (const x of r.views.find((v) => v.id === 'readiness')?.release_requires ?? []) if (!ids.has(x)) err.push(`release_requires: ${x} が無い`)
  const arts = new Set(r.artifacts.map((a) => a.id))
  for (const k of acceptedRisks.risks) {
    if (k.type !== 'dependency') err.push('受容は依存だけ')
    if (!arts.has(k.match?.artifact)) err.push(`受容の成果物 ${k.match?.artifact} が無い`)
    if (!(k.match?.advisory && k.match?.package && k.match?.versions?.length)) err.push('受容の照合キーが足りない')
    if (!(Date.parse(k.expires_utc) > Date.parse(k.accepted_utc))) err.push('受容の期限')
    for (const t of k.mitigation?.tests ?? []) if (!exists(`${t.package}/${t.id.split(':')[1]}`)) err.push(`緩和のテスト ${t.id} が無い`)
  }
  // 影響の上限（na で外れうる項目を外した最悪も）
  let worst = 0, worstId = '', ai = 0
  for (const d of r.domains) {
    const its = r.items.filter((i) => i.domain === d.id && scored(i))
    if (!its.length) err.push(`${d.id}: 日次で点の付く項目が0`)
    for (const i of its) {
      const keep = its.filter((j) => j === i || !j.na)
      const v = 100 * d.weight * i.points / keep.reduce((a, j) => a + j.points, 0)
      if (v > worst) { worst = v; worstId = i.id }
    }
    const keepAi = its.filter((j) => j.kind.includes('ai') || !j.na)
    const sum = keepAi.reduce((a, j) => a + j.points, 0)
    for (const i of keepAi) if (i.kind.includes('ai')) ai += 100 * d.weight * i.points / sum
  }
  if (worst > S.limits.max_item_impact) err.push(`1項目の影響 ${worst.toFixed(2)}（${worstId}）が上限 ${S.limits.max_item_impact} を超える`)
  if (ai > S.limits.max_ai_impact) err.push(`AI の関わる項目の合計 ${ai.toFixed(2)} が上限 ${S.limits.max_ai_impact} を超える`)
  const n = r.items.length, ns = r.items.filter(scored).length
  if (doc !== null && !doc.includes(`${n}項目（点が付くもの${ns}）`)) err.push(`docs/health-assessment.md の項目数が ${n}項目（点が付くもの${ns}）と合わない`)
  return { errors: err, report: { version: r.version, items: n, scored: ns, parts: parts.size, worst_item: [worstId, Math.round(worst * 100) / 100], ai_worst: Math.round(ai * 100) / 100 } }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
  const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'))
  const { errors, report } = checkRubric(read('quality/rubric.json'), {
    acceptedRisks: read('quality/accepted-risks.json'),
    exists: (p) => existsSync(join(root, p)),
    doc: readFileSync(join(root, 'docs/health-assessment.md'), 'utf8'),
  })
  if (errors.length) { console.error('基準の検査で NG:\n' + errors.map((e) => '  - ' + e).join('\n')); process.exit(1) }
  console.log(`基準の検査 OK（${report.version}・${report.items}項目・点が付くもの${report.scored}・部分${report.parts}・1項目の最悪の影響 ${report.worst_item[1]}（${report.worst_item[0]}）・AI の最悪 ${report.ai_worst}）`)
}
