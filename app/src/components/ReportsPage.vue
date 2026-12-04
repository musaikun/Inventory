<script setup>
/**
 * 帳票（メニューの「帳票」・User決定 2026-12-04・モック https://claude.ai/artifact/3qCHeCwgRuQB8JVDCdPtwN）。
 * 月を選び、帳票を押すと紙面の見本。下の PDF・Excel・CSV で出す。中身は services/reportBuild.js、ファイルは utils/reportFile.js。
 * 金額を見る権限（money）が無い人は、金額の列なしで出す。今までの「書き出す」は下の「データの書き出し」から
 */
import { ref, computed } from 'vue'
import { can, storeName } from '../composables/useAuth.js'
import { shopCode } from '../composables/useStore.js'
import { useConfig } from '../composables/useConfig.js'
import { useHistory } from '../composables/useHistory.js'
import { useMovements } from '../composables/useMovements.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { runBusy } from '../composables/useBusy.js'
import { notify } from '../composables/askConfirm.js'
import { monthRange, buildStocktakeReport, buildLedgerReport, buildMovementLedger } from '../services/reportBuild.js'
import { viewCols, fmtCell, downloadReport, printReport } from '../utils/reportFile.js'
import { localDateKey } from '../utils/localDate.js'

const emit = defineEmits(['close', 'data'])
useEscapeKey(() => emit('close'))
const { config } = useConfig()
const { getSnapshots } = useHistory()
const { getMovements, getAllMovements } = useMovements()

const today = localDateKey()
const months = (() => {
  const out = []
  const [y, m] = today.split('-').map(Number)
  for (let i = 0; i < 13; i++) {
    const d = new Date(y, m - 1 - i, 1)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  return out
})()
const _mLabel = ym => { const [y, m] = ym.split('-').map(Number); return `${y}年${m}月` }
// 月の初め（10日まで）は、ふつう前の月の帳票を出すので前の月を選んでおく
const month = ref(Number(today.slice(8, 10)) <= 10 ? months[1] : months[0])
const range = computed(() => monthRange(month.value))

const KINDS = [
  { k: 'stocktake', ic: '棚', t: '棚卸表', s: '月末の在庫の数と金額。税理士・決算に' },
  { k: 'ledger', ic: '受', t: '在庫受払表', s: '期首＋入庫−出庫＝帳簿、実棚との差' },
  { k: 'moves', ic: '台', t: '入出庫台帳', s: '1件ずつ、いつ・誰が・何を・いくつ' },
  { k: 'order', ic: '発', t: '発注書', s: '業者ごとに、品目・数・納品日', soon: true },
  { k: 'daily', ic: '日', t: '日報', s: 'その日のやること・入出庫・棚卸', soon: true },
  { k: 'haccp', ic: '衛', t: '衛生管理の記録', s: 'HACCP。チェック表の記録から', soon: true },
]
const kind = ref('stocktake')
const money = computed(() => can('money'))
const rep = computed(() => {
  const opt = { ...range.value, money: money.value }
  if (kind.value === 'stocktake') return buildStocktakeReport(getSnapshots(), config, opt)
  if (kind.value === 'ledger') return buildLedgerReport(getSnapshots(), getMovements(), config, opt)
  if (kind.value === 'moves') return buildMovementLedger(getAllMovements(), config, opt)
  return null
})
const cols = computed(() => (rep.value ? viewCols(rep.value) : []))
// 期末棚卸高（会計ソフトの決算整理・月次で入れる額・User 2026-12-04）。月の最後の棚卸の金額の合計。単価の無い品目は入らないので件数を並べる
const closing = computed(() => {
  if (!money.value) return null
  const r = buildStocktakeReport(getSnapshots(), config, { ...range.value, money: true })
  if (!r) return null
  return { yen: r.total?.amount ?? null, date: r.rows[0]?.date ?? '', unpriced: r.rows.filter(x => x.amount == null).length }
})
const copied = ref(false)
async function copyClosing() {
  try { await navigator.clipboard.writeText(String(closing.value.yen)); copied.value = true; setTimeout(() => { copied.value = false }, 1500) } catch (_) { notify('コピーできませんでした') }
}
const store = computed(() => [storeName.value, shopCode.value ? `（${shopCode.value}）` : ''].join(''))
const _base = () => `${rep.value.title}_${month.value}`

async function out(fmt) {
  if (!rep.value) return
  if (fmt === 'pdf') {
    const t = new Date()
    printReport(rep.value, { store: store.value, at: `${today.replaceAll('-', '/')} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` })
    return
  }
  try { await runBusy('出力しています', () => downloadReport(rep.value, fmt, _base())) } catch (e) { notify(e?.message || '出力できませんでした') }
}
</script>

<template>
  <div class="rpp-bg pt-fade" @click.self="emit('close')">
    <section class="rpp pt-sheet" role="dialog" aria-modal="true" aria-label="帳票">
      <header class="rpp-h">
        <b>帳票</b>
        <button type="button" class="rpp-x" aria-label="閉じる" @click="emit('close')">✕</button>
      </header>
      <div class="rpp-body">
        <div class="rpp-side">
          <select v-model="month" class="rpp-m" aria-label="期間">
            <option v-for="m in months" :key="m" :value="m">{{ _mLabel(m) }}（{{ Number(monthRange(m).to.slice(5, 7)) }}/1〜{{ Number(monthRange(m).to.slice(5, 7)) }}/{{ Number(monthRange(m).to.slice(8)) }}）</option>
          </select>
          <div class="rpp-list" role="radiogroup" aria-label="帳票の種類">
            <button v-for="r in KINDS" :key="r.k" type="button" role="radio" :aria-checked="kind === r.k"
              :class="['rpp-k', { on: kind === r.k, soon: r.soon }]" :disabled="r.soon" @click="kind = r.k">
              <i aria-hidden="true">{{ r.ic }}</i>
              <span><b>{{ r.t }}</b><small>{{ r.s }}</small></span>
              <em v-if="r.soon">準備中</em>
            </button>
          </div>
          <button type="button" class="rpp-data" @click="emit('data')">
            <span><b>データの書き出し</b><small>品目・棚卸結果・発注・入出庫・業務・変更の記録</small></span><span aria-hidden="true">›</span>
          </button>
        </div>

        <div class="rpp-main">
          <div v-if="closing && (kind === 'stocktake' || kind === 'ledger')" class="rpp-close">
            <span>
              <small>期末棚卸高（{{ Number(closing.date.slice(5, 7)) }}/{{ Number(closing.date.slice(8, 10)) }} 棚卸）</small>
              <b>{{ closing.yen != null ? `¥${closing.yen.toLocaleString('ja-JP')}` : '—' }}</b>
              <em>freee などの会計ソフトで、決算整理（月次なら月末）に入れる額</em>
              <em v-if="closing.unpriced" class="warn">単価が無い {{ closing.unpriced }}品目は入っていません</em>
            </span>
            <button v-if="closing.yen != null" type="button" @click="copyClosing">{{ copied ? 'コピーしました' : '数字をコピー' }}</button>
          </div>
          <div class="rpp-paper" aria-label="見本">
            <template v-if="rep">
              <div class="rpp-ph">
                <h2>{{ rep.title }}</h2>
                <span v-for="m in rep.meta" :key="m">{{ m }}</span>
              </div>
              <div class="rpp-scroll">
                <table>
                  <thead><tr><th v-for="c in cols" :key="c.key" :class="{ n: c.num }">{{ c.label }}</th></tr></thead>
                  <tbody>
                    <tr v-for="(r, i) in rep.rows" :key="i">
                      <td v-for="c in cols" :key="c.key" :class="{ n: c.num, neg: c.sign && Number(r[c.key]) < 0 }">{{ fmtCell(c, r[c.key]) }}</td>
                    </tr>
                    <tr v-if="rep.total" class="sum">
                      <td v-for="c in cols" :key="c.key" :class="{ n: c.num, neg: c.sign && Number(rep.total[c.key]) < 0 }">{{ fmtCell(c, rep.total[c.key]) }}{{ c.key === 'diff_qty' && rep.total._diffYen && rep.total[c.key] != null ? '円' : '' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p v-if="rep.note" class="rpp-note">{{ rep.note }}</p>
              <p v-if="!money" class="rpp-note">金額を見る権限が無いので、金額の列は出しません</p>
            </template>
            <p v-else class="rpp-empty">{{ _mLabel(month) }}の記録はありません{{ kind === 'stocktake' ? '（この月に完了した棚卸がありません）' : '' }}</p>
          </div>
          <div class="rpp-fmt">
            <button type="button" class="go" :disabled="!rep" @click="out('pdf')">PDF<small>印刷・提出</small></button>
            <button type="button" :disabled="!rep" @click="out('xlsx')">Excel<small>見る・直す</small></button>
            <button type="button" :disabled="!rep" @click="out('csv')">CSV<small>ほかのソフトへ</small></button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.rpp-bg { position: fixed; inset: 0; z-index: 100; background: rgba(6, 34, 43, .35); display: flex; align-items: flex-end; justify-content: center; }
.rpp { box-sizing: border-box; width: 100%; max-width: 1080px; height: 94vh; display: flex; flex-direction: column; background: var(--bg, #edf5f7); border-radius: 18px 18px 0 0; box-shadow: 0 -8px 30px rgba(0, 0, 0, .25); overflow: hidden; }
.rpp-h { display: flex; align-items: center; padding: 14px 16px 8px; }
.rpp-h b { flex: 1; font-size: 17px; font-weight: 900; color: var(--text, #12303a); }
.rpp-x { border: none; background: none; font-size: 18px; font-weight: 800; color: #4c6a72; cursor: pointer; padding: 4px 8px; }
.rpp-body { flex: 1; min-height: 0; overflow-y: auto; display: grid; gap: 12px; padding: 0 12px calc(14px + env(safe-area-inset-bottom, 0px)); align-content: start; }
.rpp-side, .rpp-main { min-width: 0; display: grid; gap: 8px; align-content: start; }
.rpp-m { width: 100%; min-height: 44px; border: 1.5px solid #d6e6ea; border-radius: 10px; padding: 0 10px; font: inherit; font-size: 15px; font-weight: 800; background: #fff; color: #12303a; }
.rpp-list { display: grid; gap: 6px; }
.rpp-k { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border: 1.5px solid #d6e6ea; border-radius: 14px; background: #fff; font: inherit; text-align: left; color: #12303a; cursor: pointer; }
.rpp-k.on { border-color: var(--primary, #0e7490); background: #e3f2f6; }
.rpp-k.soon { opacity: .5; cursor: default; }
.rpp-k i { flex: none; width: 34px; height: 34px; border-radius: 10px; background: #e3f2f6; display: grid; place-items: center; font-style: normal; font-weight: 900; color: var(--primary, #0e7490); font-size: 13px; }
.rpp-k span { flex: 1; min-width: 0; }
.rpp-k b { display: block; font-size: 15px; }
.rpp-k small { display: block; font-size: 12px; color: #4c6a72; line-height: 1.4; }
.rpp-k em { flex: none; font-style: normal; font-size: 11px; font-weight: 800; color: #4c6a72; background: #edf5f7; border-radius: 6px; padding: 2px 6px; }
.rpp-data { display: flex; align-items: center; gap: 8px; width: 100%; margin-top: 4px; padding: 10px 12px; border: 1.5px dashed #c6d9de; border-radius: 14px; background: none; font: inherit; text-align: left; color: #12303a; cursor: pointer; }
.rpp-data span:first-child { flex: 1; min-width: 0; }
.rpp-data b { display: block; font-size: 14px; }
.rpp-data small { display: block; font-size: 12px; color: #4c6a72; }
.rpp-close { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-radius: 14px; background: #fff; border: 1.5px solid #fcd34d; }
.rpp-close span { flex: 1; min-width: 0; display: grid; gap: 1px; }
.rpp-close small { font-size: 12px; font-weight: 800; color: #92400e; }
.rpp-close b { font-size: 24px; font-weight: 900; color: #12303a; font-variant-numeric: tabular-nums; }
.rpp-close em { font-style: normal; font-size: 11.5px; font-weight: 700; color: #4c6a72; }
.rpp-close em.warn { color: #b45309; }
.rpp-close button { flex: none; min-height: 40px; border: 1.5px solid #f59e0b; border-radius: 10px; background: #fffbeb; color: #92400e; font: inherit; font-size: 13px; font-weight: 800; padding: 0 12px; cursor: pointer; }
.rpp-paper { background: #fff; border-radius: 8px; box-shadow: 0 4px 16px rgba(6, 34, 43, .1); padding: 14px; color: #12303a; min-height: 160px; }
.rpp-ph { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 14px; border-bottom: 2px solid #12303a; padding-bottom: 6px; margin-bottom: 8px; }
.rpp-ph h2 { flex: 1 1 auto; margin: 0; font-size: 18px; }
.rpp-ph span { font-size: 12px; color: #4c6a72; white-space: nowrap; }
.rpp-scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: 12.5px; font-variant-numeric: tabular-nums; }
th { background: #eef5f7; font-weight: 800; text-align: left; padding: 5px 6px; border-bottom: 1px solid #c9dade; white-space: nowrap; }
td { padding: 5px 6px; border-bottom: 1px solid #e4edef; }
.n { text-align: right; white-space: nowrap; }
.neg { color: #b91c1c; font-weight: 800; }
tr.sum td { font-weight: 900; border-top: 2px solid #12303a; border-bottom: none; }
.rpp-note { margin: 8px 0 0; font-size: 12px; color: #4c6a72; }
.rpp-empty { margin: 40px 0; text-align: center; font-size: 14px; font-weight: 700; color: #4c6a72; }
.rpp-fmt { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.rpp-fmt button { min-height: 52px; border-radius: 12px; border: 1.5px solid #d6e6ea; background: #fff; color: #12303a; font: inherit; font-weight: 900; font-size: 15px; cursor: pointer; }
.rpp-fmt button.go { background: var(--primary, #0e7490); border-color: var(--primary, #0e7490); color: #fff; }
.rpp-fmt button:disabled { opacity: .45; cursor: default; }
.rpp-fmt small { display: block; font-size: 11px; font-weight: 700; opacity: .85; }
@media (min-width: 860px) {
  .rpp-body { grid-template-columns: 320px minmax(0, 1fr); padding: 0 20px 20px; }
  .rpp-bg { align-items: center; }
  .rpp { border-radius: 18px; height: 88vh; }
}
</style>
