// 品質の測定の表示（HEALTH-001 Phase 1）。
//   renderMarkdown … HEALTH.md（R2 の health/ に置き、Obsidian で読む。中身まで書く）
//   renderIssue    … 公開の issue（点・件数・ID だけ。脆弱性の中身や設定の詳細は書かない → D-057）
const STATE = { pass: '合格', partial: '一部', fail: '不合格', unknown: '未確認', n_a: '対象外', info: '参考', not_judged: '判定しない', accepted_exception: '受容つき合格' }
const REASON = { not_implemented: '未実装', no_access: '権限なし', stale: '古い', error: '検査の失敗', not_run: '未実行' }
const n1 = (x) => (x == null ? '—' : Number(x).toFixed(1))
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`)

// 測定の成否（品質の点とは別）
function measured(r) {
  const c = r.collection
  const unk = r.items.filter((i) => i.status === 'unknown')
  const by = Object.entries(unk.reduce((a, i) => ({ ...a, [i.reason]: (a[i.reason] ?? 0) + 1 }), {})).map(([k, n]) => `${REASON[k] ?? k} ${n}`)
  return `- 測定: 集めた部分 ${c ? `${c.ok}/${c.attempted}（検査の失敗 ${c.error.length}・証拠なし ${c.none.length}）` : '—'}・未確認の項目 ${unk.length}${by.length ? `（${by.join('・')}）` : ''}`
}
// 基準・採点・許可の一覧の変更（AI が点を上げるために基準を緩めていないかを人が見る → health-assessment.md §5）
function changed(changes) {
  if (!changes) return []
  return [changes.length ? `- **基準・採点・許可の一覧が変わった**（直近2日・${changes.length}件）: ${changes.map((c) => `\`${c.sha}\``).join('・')}。中身を確かめる` : '- 基準・採点・許可の一覧の変更: 直近2日なし']
}

function headline(r) {
  const o = r.overall
  const L = []
  if (r.assumptions?.['A-1']?.holds === false) L.push('> **前提が崩れている**: リポジトリが公開ではない（A-1）。点は変えていないが、ゲートの一部が測れない', '')
  else if (r.assumptions?.['A-1']?.holds == null) L.push('> 前提 A-1（リポジトリが公開）を確かめられなかった', '')
  L.push(`- 総合 **${n1(o?.confirmed)}（${o?.rank ?? '—'}）**・上限 ${n1(o?.upper)}・確認率 ${pct(o?.coverage)}・信頼度 ${o?.confidence == null ? '—' : o.confidence.toFixed(2)}`)
  L.push(`- 公開の判定: **${r.readiness.state}**${r.readiness.accepted ? '（受容あり）' : ''}`)
  L.push(measured(r))
  L.push(`- 対象: \`${r.target.sha.slice(0, 8)}\`・基準 ${r.rubric_version}・as_of ${r.as_of}・指紋 \`${r.fingerprint.slice(0, 12)}\``)
  return L
}
const counts = (items, st) => items.filter((i) => i.status === st)

const saved = (file) => (file ? [`- 記録: \`${file.name}\`・sha256 \`${file.sha256}\`（R2 の写しが書き換わっていないかをこの値で確かめる）`] : [])

export function renderIssue(r, { runUrl, changes, file } = {}) {
  const L = ['<!-- health-report -->', `## 品質の測定（日次）${r.as_of.slice(0, 10)}`, '', ...headline(r), ...changed(changes), ...saved(file), '']
  L.push('| 見方 | 確定 | 上限 | 確認率 |', '|---|---:|---:|---:|')
  for (const v of r.views) L.push(`| ${v.name} | ${v.na ? '—' : `${n1(v.confirmed)}（${v.rank}）`} | ${n1(v.upper)} | ${pct(v.coverage)} |`)
  L.push('', '| 領域 | 重み | 確定 | 上限 | 確認率 |', '|---|---:|---:|---:|---:|')
  for (const d of r.domains) L.push(`| ${d.id} ${d.name} | ${d.weight} | ${d.na ? '—' : n1(d.confirmed)} | ${n1(d.upper)} | ${pct(d.coverage)} |`)
  L.push('', '**ゲート**: ' + r.gates.filter((g) => g.state !== 'not_judged').map((g) => `${g.id} ${STATE[g.state]}`).join('・'))
  const fail = [...counts(r.items, 'fail'), ...counts(r.items, 'partial')]
  L.push('', `**不合格・一部（${fail.length}）**: ${fail.map((i) => i.id).join('・') || 'なし'}`)
  const unk = counts(r.items, 'unknown')
  const byReason = Object.entries(unk.reduce((a, i) => ({ ...a, [i.reason]: (a[i.reason] ?? 0) + 1 }), {})).map(([k, n]) => `${REASON[k] ?? k} ${n}`)
  L.push(`**未確認（${unk.length}）**: ${byReason.join('・') || 'なし'}`)
  L.push('', '中身（証拠の値・ゲートの内訳）は R2 の `health/HEALTH.md`（Obsidian）で読む。この issue には点・件数・ID だけを書く（D-057）。')
  if (runUrl) L.push(`run: ${runUrl}`)
  return L.join('\n')
}

export function renderMarkdown(r, evidence = [], { changes, file } = {}) {
  const L = ['---', 'summary: 品質の測定（日次）の最新の結果。scripts/health/run.mjs が書く。手で直さない', 'status: 記録', '---', '', `# 品質の測定 ${r.as_of.slice(0, 10)}`, '', ...headline(r), ...changed(changes), ...saved(file), '']
  L.push('## 見方', '', '| 見方 | 確定 | 上限 | 確認率 |', '|---|---:|---:|---:|')
  for (const v of r.views) L.push(`| ${v.name} | ${v.na ? '—' : `${n1(v.confirmed)}（${v.rank}）`} | ${n1(v.upper)} | ${pct(v.coverage)} |`)
  L.push('', '## 領域', '', '| 領域 | 重み | 確定 | 上限 | 確認率 | 合格 | 一部 | 不合格 | 未確認 |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const d of r.domains) L.push(`| ${d.id} ${d.name} | ${d.weight} | ${d.na ? '—' : n1(d.confirmed)} | ${n1(d.upper)} | ${pct(d.coverage)} | ${d.counts?.pass ?? 0} | ${d.counts?.partial ?? 0} | ${d.counts?.fail ?? 0} | ${d.counts?.unknown ?? 0} |`)
  L.push('', '## ゲート', '', '| ゲート | 状態 | 内訳 |', '|---|---|---|')
  for (const g of r.gates) L.push(`| ${g.id} ${g.name} | ${STATE[g.state] ?? g.state} | ${(g.results ?? []).map((x) => `${x.id}${x.artifact ? `@${x.artifact}` : ''}: ${STATE[x.state]}${x.reason ? `（${REASON[x.reason] ?? x.reason}）` : ''}`).join('<br>')} |`)
  const ev = new Map(evidence.map((e) => [e.part + (e.artifact ? '@' + e.artifact : ''), e]))
  const valueOf = (i) => {
    const vs = [...ev.entries()].filter(([k]) => k.startsWith(i.id + '.')).map(([k, e]) => `${k.slice(i.id.length + 1)}: ${JSON.stringify(e.value)}`)
    return vs.join('<br>').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').slice(0, 600)
  }
  for (const st of ['fail', 'partial', 'unknown', 'pass', 'info', 'n_a']) {
    const list = counts(r.items, st)
    if (!list.length) continue
    L.push('', `## ${STATE[st]}（${list.length}）`, '')
    if (st === 'unknown') {
      const by = list.reduce((a, i) => ({ ...a, [i.reason]: [...(a[i.reason] ?? []), i.id] }), {})
      for (const [k, ids] of Object.entries(by)) L.push(`- ${REASON[k] ?? k}（${ids.length}）: ${ids.join('・')}`)
      continue
    }
    L.push('| 項目 | 点 | 値 |', '|---|---:|---|')
    for (const i of list) L.push(`| ${i.id} ${i.name} | ${i.points} | ${valueOf(i)} |`)
  }
  return L.join('\n') + '\n'
}
